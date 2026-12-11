// The browser (apps/club-circuit-core/remote.js) and the server (sync.js) each carry the change-op logic.
// These tests check that they agree on random documents, and that every change the browser makes is accepted by the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const remoteSrc = readFileSync(join(root, 'apps/club-circuit-core/remote.js'), 'utf8')
  .replace(/^function applyOps/m, 'export function applyOps')
  .replace(/^function canon/m, 'export function canon');
const tmpFile = join(mkdtempSync(join(tmpdir(), 'ccc-remote-')), 'remote.mjs');
writeFileSync(tmpFile, remoteSrc);
const remote = await import(pathToFileURL(tmpFile).href);
const server = await import(pathToFileURL(join(root, 'sync.js')).href);

const KEYS = ['guests', 'team', 'options', 'info', 'days', 'x'];
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function rng(seed) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

function generator(seed) {
  const rnd = rng(seed);
  const pick = a => a[Math.floor(rnd() * a.length)];
  let uniq = 0;
  const leaf = () => pick([1, 0, -3.5, 'a', '', true, false, null, 'zz' + Math.floor(rnd() * 3)]);
  const items = () => Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({ id: 'u' + uniq++, v: leaf(), n: { q: leaf() } }));
  const obj = d => {
    const o = {};
    for (let i = Math.floor(rnd() * 4); i > 0; i--) o[pick(KEYS)] = gen(d + 1);
    return o;
  };
  function gen(d) {
    const r = rnd();
    if (d > 3 || r < 0.35) return leaf();
    if (r < 0.6) return obj(d);
    if (r < 0.8) return items();
    return [leaf(), leaf()];
  }
  function mutate(v, d) {
    if (Array.isArray(v) && v.length && isObj(v[0]) && 'id' in v[0]) {
      const out = v.map(x => ({ ...x }));
      const op = rnd();
      if (op < 0.3 && out.length) out.splice(Math.floor(rnd() * out.length), 1);
      else if (op < 0.6 && out.length) out[Math.floor(rnd() * out.length)].v = leaf();
      else out.push({ id: 'u' + uniq++, v: leaf(), n: { q: leaf() } });
      return out;
    }
    if (isObj(v)) {
      const o = { ...v };
      const ks = Object.keys(o);
      const op = rnd();
      if (op < 0.2 && ks.length) delete o[pick(ks)];
      else if (op < 0.5 && ks.length) o[pick(ks)] = mutate(o[pick(ks)], d + 1);
      else o[pick(KEYS)] = gen(d + 1);
      return o;
    }
    return rnd() < 0.5 ? leaf() : v;
  }
  return { rnd, gen, mutate, pick };
}

test('browser and server apply the same changes and agree on random documents', () => {
  let opsTotal = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const { rnd, gen, mutate, pick } = generator(seed);
    const a = {};
    for (const k of KEYS.slice(0, 4)) a[k] = gen(0);
    const b = {};
    for (const k of Object.keys(a)) if (rnd() < 0.9) b[k] = mutate(a[k], 0);
    if (rnd() < 0.3) b[pick(KEYS)] = gen(0);

    const ops = [];
    remote.diff(a, b, [], ops);
    opsTotal += ops.length;
    assert.equal(server.validateOps(ops), '', `server rejected ops from seed ${seed}`);

    const viaServer = structuredClone(a);
    server.applyOps(viaServer, ops);
    const viaBrowser = structuredClone(a);
    remote.applyOps(viaBrowser, ops);
    assert.equal(server.canon(viaServer), server.canon(b), `server result differs, seed ${seed}`);
    assert.equal(remote.canon(viaBrowser), remote.canon(b), `browser result differs, seed ${seed}`);
  }
  assert.ok(opsTotal > 1000, 'the generator should produce a meaningful number of changes');
});
