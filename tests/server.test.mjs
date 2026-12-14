// Runs server.js on a temporary data folder and checks the sign-in, role, sync and messaging rules over HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createIssuer } from 'node:http';
import { generateKeyPairSync, createSign } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4800 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${PORT}`;
const APP_ID = 'club-circuit-test-app';
const KID = 'test-key';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
let child, issuer, issuerServer;

const env = { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: mkdtempSync(join(tmpdir(), 'ccc-data-')) };
delete env.DEV_USER_EMAIL;
delete env.MESSAGING_LIVE;

const userIds = {};
const b64url = s => Buffer.from(s).toString('base64url');
function tokenFor(email) {
  userIds[email] ??= Object.keys(userIds).length + 1;
  const now = Math.floor(Date.now() / 1000);
  const signed = b64url(JSON.stringify({ alg: 'RS256', kid: KID })) + '.' + b64url(JSON.stringify({
    iss: issuer, aud: APP_ID, sub: `user:${userIds[email]}`, iat: now, exp: now + 300,
    email, email_verified: true, name: email, idp: { provider: 'cursor', sub: email },
    kind: 'person', ver: 2, app_visibility: 'private'
  }));
  return signed + '.' + createSign('RSA-SHA256').update(signed).sign(privateKey).toString('base64url');
}

before(async () => {
  issuerServer = createIssuer((req, res) => {
    if (req.url !== '/keys') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise(resolve => issuerServer.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${issuerServer.address().port}`;
  env.CURSOR_APP_ID = APP_ID;
  env.CURSOR_APP_IDENTITY_ISSUER = issuer;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 10000);
    child.stdout.on('data', d => { if (String(d).includes('listening')) { clearTimeout(timer); resolve(); } });
    child.on('exit', code => reject(new Error('server exited with ' + code)));
  });
});

after(() => {
  if (child) child.kill();
  if (issuerServer) issuerServer.close();
});

const call = async (method, path, user, body, extraHeaders = {}) => {
  const headers = { ...extraHeaders };
  if (user) headers['x-cursor-identity-v2'] = tokenFor(user);
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await r.json(); } catch (e) { json = null; }
  return { status: r.status, json };
};

const team = [
  { id: 't1', email: 'admin@x.com', role: 'Admin' },
  { id: 't2', email: 'ops@x.com', role: 'Ops' },
  { id: 't3', email: 'view@x.com', role: 'Viewer' }
];
const upsertGuest = (id, name) => ({ ops: [{ op: 'upsert', path: ['guests'], item: { id, name } }] });

test('health is open and state needs a signed-in user', async () => {
  assert.equal((await call('GET', '/health')).status, 200);
  assert.equal((await call('GET', '/api/state')).status, 401);
  assert.equal((await call('GET', '/api/me')).status, 401);
  const me = await call('GET', '/api/me', 'admin@x.com');
  assert.equal(me.status, 200);
  assert.equal(me.json.email, 'admin@x.com');
});

test('a forged signature or a plain identity header is not a signed-in user', async () => {
  const forged = tokenFor('admin@x.com').slice(0, -2) + 'AA';
  assert.equal((await call('GET', '/api/state', null, undefined, { 'x-cursor-identity-v2': forged })).status, 401);
  assert.equal((await call('GET', '/api/state', null, undefined, { 'x-ms-client-principal-name': 'admin@x.com' })).status, 401);
});

test('the first writer seeds the team, then roles decide what can be written', async () => {
  const seed = await call('POST', '/api/ops', 'admin@x.com', { ops: [{ op: 'set', path: ['team'], value: team }] });
  assert.equal(seed.status, 200);
  assert.equal((await call('POST', '/api/ops', 'view@x.com', upsertGuest('g0', 'V'))).status, 403);
  assert.equal((await call('POST', '/api/ops', 'ops@x.com', upsertGuest('g1', 'O'))).status, 200);
  assert.equal((await call('GET', '/api/state?since=0', 'view@x.com')).status, 200);
});

test('only Admins can change who is an Admin', async () => {
  const demote = { ops: [{ op: 'set', path: ['team'], value: [{ id: 't1', email: 'admin@x.com', role: 'Ops' }, { id: 't2', email: 'ops@x.com', role: 'Ops' }] }] };
  assert.equal((await call('POST', '/api/ops', 'ops@x.com', demote)).status, 403);
  const self = { ops: [{ op: 'upsert', path: ['team'], item: { id: 't2', email: 'ops@x.com', role: 'Admin' } }] };
  assert.equal((await call('POST', '/api/ops', 'ops@x.com', self)).status, 403);
  const promote = { ops: [{ op: 'upsert', path: ['team'], item: { id: 't2', email: 'ops@x.com', role: 'Admin' } }] };
  assert.equal((await call('POST', '/api/ops', 'admin@x.com', promote)).status, 200);
});

test('settings paths are not accepted from the browser', async () => {
  const r = await call('POST', '/api/ops', 'admin@x.com', { ops: [{ op: 'set', path: ['ui', 'x'], value: 1 }] });
  assert.equal(r.status, 400);
});

test('one admin session sees another admin session\'s change', async () => {
  const before = (await call('GET', '/api/state?since=0', 'admin@x.com')).json.version;
  assert.equal((await call('POST', '/api/ops', 'admin@x.com', upsertGuest('g2', 'A'))).status, 200);
  const after = await call('GET', `/api/state?since=${before}`, 'ops@x.com');
  assert.equal(after.status, 200);
  assert.ok(after.json.doc.guests.some(g => g.id === 'g2'));
});

test('messages: viewers are refused, live sending is off by default, bad numbers are refused', async () => {
  const msg = { channel: 'whatsapp', to: '+39 333 1234567', body: 'hi' };
  assert.equal((await call('POST', '/api/send', 'view@x.com', msg)).status, 403);
  const off = await call('POST', '/api/send', 'ops@x.com', msg);
  assert.equal(off.status, 200);
  assert.equal(off.json.status, 'Not sent');
  assert.equal((await call('POST', '/api/send', 'ops@x.com', { channel: 'sms', to: 'abc', body: 'hi' })).status, 400);
});
