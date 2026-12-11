// Shared by server.js. The page has its own copy of these helpers (apps/club-circuit-core/remote.js).
// A change is one small edit:
//   { op: 'set',    path: ['options','kit'], value }   set a value
//   { op: 'unset',  path: ['info','r1'] }              remove a key
//   { op: 'upsert', path: ['guests'], item }           add or replace one item of a list (items have an id)
//   { op: 'del',    path: ['guests'], id }             remove one item of a list

const BAD = new Set(['__proto__', 'constructor', 'prototype']);
export const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Same text for the same content, whatever the order of the keys.
export function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (isObj(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  const s = JSON.stringify(v);
  return s === undefined ? 'null' : s;
}

// Returns an error text, or '' when the changes look fine.
export function validateOps(ops) {
  if (!Array.isArray(ops)) return 'The changes must be a list.';
  if (ops.length > 5000) return 'Too many changes at once.';
  for (const o of ops) {
    if (!isObj(o) || !['set', 'unset', 'upsert', 'del'].includes(o.op)) return 'Unknown change.';
    if (!Array.isArray(o.path) || o.path.length < 1 || o.path.length > 8) return 'Bad path.';
    if (!o.path.every(k => typeof k === 'string' && k.length > 0 && k.length <= 120 && !BAD.has(k))) return 'Bad path.';
    if (o.path[0] === 'ui') return 'The screen settings are not shared.';
    if (o.op === 'set' && !('value' in o)) return 'A value is missing.';
    if (o.op === 'upsert' && !(isObj(o.item) && typeof o.item.id === 'string')) return 'An item needs an id.';
    if (o.op === 'del' && typeof o.id !== 'string') return 'An id is missing.';
  }
  return '';
}

// Applies validated changes to doc, in place. Throws on a path that goes through a list.
export function applyOps(doc, ops) {
  const walk = (path, create) => {
    let cur = doc;
    for (const k of path) {
      if (Array.isArray(cur[k])) throw new Error('bad path');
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
