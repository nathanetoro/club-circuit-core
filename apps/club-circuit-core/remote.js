// Keeps the page's data in step with the shared data on the server (deployed app only).
// The page sends small changes (one guest, one slot...), asks the server for everyone else's,
// and merges them into the live objects, so an open form keeps working on the right object.

const BAD = new Set(['__proto__', 'constructor', 'prototype']);
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => JSON.parse(JSON.stringify(v));
const idArr = a => Array.isArray(a) && a.length > 0 && a.every(x => isObj(x) && typeof x.id === 'string');

// Same text for the same content, whatever the order of the keys.
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (isObj(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  const s = JSON.stringify(v);
  return s === undefined ? 'null' : s;
}

// The changes that turn a into b.
export function diff(a, b, path, ops) {
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (!(k in b)) ops.push({ op: 'unset', path: [...path, k] });
    for (const k of Object.keys(b)) {
      if (!(k in a)) ops.push({ op: 'set', path: [...path, k], value: b[k] });
      else diff(a[k], b[k], [...path, k], ops);
    }
    return;
  }
  if (Array.isArray(a) && Array.isArray(b) && (a.length || b.length) && (!a.length || idArr(a)) && (!b.length || idArr(b))) {
    const am = new Map(a.map(x => [x.id, canon(x)]));
    const seen = new Set();
    for (const x of b) { seen.add(x.id); if (am.get(x.id) !== canon(x)) ops.push({ op: 'upsert', path, item: x }); }
    for (const id of am.keys()) if (!seen.has(id)) ops.push({ op: 'del', path, id });
    return;
  }
  if (canon(a) !== canon(b)) ops.push({ op: 'set', path, value: b });
}

function applyOps(doc, ops) {
  const walk = (path, create) => {
    let cur = doc;
    for (const k of path) {
      if (BAD.has(k) || Array.isArray(cur[k])) throw new Error('bad path');
      if (!isObj(cur[k])) { if (!create) return null; cur[k] = {}; }
      cur = cur[k];
    }
    return cur;
  };
  for (const o of ops) {
    const parent = o.path.slice(0, -1), last = o.path[o.path.length - 1];
    if (o.op === 'set' || o.op === 'unset') {
      const cur = walk(parent, o.op === 'set');
      if (!cur) continue;
      if (o.op === 'set') cur[last] = o.value; else delete cur[last];
    } else {
      const cur = walk(parent, o.op === 'upsert');
      if (!cur) continue;
      if (!Array.isArray(cur[last])) { if (o.op === 'del') continue; cur[last] = []; }
      const arr = cur[last];
      const id = o.op === 'del' ? o.id : o.item.id;
      const i = arr.findIndex(x => x && x.id === id);
      if (o.op === 'upsert') { if (i >= 0) arr[i] = o.item; else arr.push(o.item); } else if (i >= 0) arr.splice(i, 1);
    }
  }
}

// Brings t in line with s, keeping the existing objects (same identity) wherever an item still exists.
function reconcile(t, s, top) {
  for (const k of Object.keys(t)) if (!(k in s) && !(top && k === 'ui')) delete t[k];
  for (const k of Object.keys(s)) {
    const a = t[k], b = s[k];
    if (isObj(a) && isObj(b)) reconcile(a, b, false);
    else if (idArr(a) && idArr(b)) {
      const byId = new Map(a.map(x => [x.id, x]));
      const out = b.map(it => { const ex = byId.get(it.id); if (ex) { reconcile(ex, it, false); return ex; } return it; });
      a.length = 0; a.push(...out);
    } else if (canon(a) !== canon(b)) t[k] = b;
  }
}

async function api(path, opts) {
  const r = await fetch(path, { ...(opts || {}), headers: { 'content-type': 'application/json' } });
  let j = null;
  try { j = await r.json(); } catch (e) { j = null; }
  if (!r.ok) { const e = new Error((j && (j.detail || j.error)) || 'The server answered HTTP ' + r.status + '.'); e.status = r.status; throw e; }
  return j;
}

export function createRemote(state, hooks) {
  let base = {}, version = 0, timer = null, busy = false, again = false, started = false;
  const setStatus = (s, d) => hooks.onStatus && hooks.onStatus(s, d);
  const docOf = () => { const d = {}; for (const k of Object.keys(state)) if (k !== 'ui') d[k] = state[k]; return d; };
  const snap = () => clone(docOf());

  function adopt(j, sent) {
    const nd = clone(j.doc);
    const extra = [];
    diff(sent, snap(), [], extra); // what the user changed while the request was running
    if (extra.length) { applyOps(nd, extra); again = true; }
    const before = canon(docOf());
    reconcile(state, nd, true);
    const after = canon(docOf());
    base = j.doc; version = j.version;
    if (before !== after && hooks.onChange) hooks.onChange();
  }

  async function onError(e) {
    if (e.status === 403) { // read-only: drop what could not be saved and show the real data
      try {
        const j = await api('/api/state');
        reconcile(state, clone(j.doc), true);
        base = j.doc; version = j.version;
        setStatus('readonly', e.message);
        if (hooks.onChange) hooks.onChange();
      } catch (e2) { setStatus('error', e2.message); }
      return;
    }
    if (e.status === 401) { setStatus('error', 'You are signed out. Reload the page.'); return; }
    setStatus('error', e.status ? e.message : 'No connection to the server. Retrying.');
  }

  async function cycle() {
    if (!started) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        const sent = snap();
        const ops = [];
        diff(base, sent, [], ops);
        let j;
        if (ops.length) { setStatus('saving'); j = await api('/api/ops', { method: 'POST', body: JSON.stringify({ ops }) }); }
        else { j = await api('/api/state?since=' + version); if (j.unchanged) { setStatus('saved'); continue; } }
        adopt(j, sent);
        setStatus('saved');
      } while (again);
    } catch (e) {
      await onError(e);
    } finally {
      busy = false;
    }
  }

  return {
    // The first read of the shared data. Throws with the server's explanation.
    async load() {
      const j = await api('/api/state');
      return { version: j.version, doc: j.doc || {} };
    },
    start(baseDoc, v) {
      base = baseDoc; version = v; started = true;
      setInterval(() => { if (document.visibilityState === 'visible') cycle(); }, 5000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cycle(); });
      window.addEventListener('focus', cycle);
      window.addEventListener('pagehide', () => {
        const ops = [];
        diff(base, snap(), [], ops);
        if (ops.length) { try { fetch('/api/ops', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) }); } catch (e) { /* leaving the page */ } }
      });
      setStatus('saved');
    },
    // Called after every change: send it in a moment.
    schedule() {
      if (!started) return;
      clearTimeout(timer);
      timer = setTimeout(cycle, 400);
    }
  };
}
