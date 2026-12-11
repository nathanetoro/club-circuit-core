// Club Circuit Core: serves the page and /health, keeps the SHARED data, and sends messages.
//   GET  /api/state?since=N  the shared data (or {unchanged:true} when nothing changed since version N)
//   POST /api/ops            apply a list of small changes to the shared data
//   GET  /api/status         which message providers have their secrets set
//   POST /api/send           send one WhatsApp or SMS message through the provider
// The shared data is one JSON file on the platform's persistent volume (/data). It is not a database:
// run a single replica. Secrets come from environment variables only (see .env.example); nothing
// is logged but status codes and the start of a provider's error text, never a token.
import { createServer } from 'node:http';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { readFile, writeFile, rename, mkdir, copyFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { applyOps, validateOps, canon } from './sync.js';

const PORT = Number(process.env.PORT || 4747);
const HOST = process.env.HOST || '0.0.0.0';
const env = name => (process.env[name] || '').trim();
const live = () => env('MESSAGING_LIVE').toLowerCase() === 'true';

const DATA_DIR = env('DATA_DIR') || (existsSync('/data') ? '/data' : join(process.cwd(), 'data'));
const FILE = join(DATA_DIR, 'state.json');
const BACKUP = join(DATA_DIR, 'state.bak.json');

/* ---------- Shared data ---------- */
let store = { version: 0, doc: {} };
let mtime = 0;
let loadError = '';

function load() {
  try {
    if (!existsSync(FILE)) { store = { version: 0, doc: {} }; mtime = 0; loadError = ''; return; }
    const m = statSync(FILE).mtimeMs;
    if (m === mtime && !loadError) return;
    const j = JSON.parse(readFileSync(FILE, 'utf8'));
    store = { version: Number(j.version) || 0, doc: j.doc && typeof j.doc === 'object' ? j.doc : {} };
    mtime = m;
    loadError = '';
  } catch (e) {
    loadError = e.message;
    console.error('Shared data could not be read:', e.message);
  }
}

let writing = Promise.resolve();
function persist() {
  const payload = JSON.stringify({ version: store.version, doc: store.doc });
  const p = writing.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    try { // keep a copy of the previous file, refreshed at most every 10 minutes
      const old = await stat(FILE).catch(() => null);
      const bak = await stat(BACKUP).catch(() => null);
      if (old && (!bak || Date.now() - bak.mtimeMs > 600000)) await copyFile(FILE, BACKUP);
    } catch (e) { console.error('Backup copy failed:', e.message); }
    const tmp = FILE + '.tmp';
    await writeFile(tmp, payload);
    try { await rename(tmp, FILE); } catch (e) { await writeFile(FILE, payload); }
    mtime = statSync(FILE).mtimeMs;
  });
  writing = p.catch(() => {});
  return p;
}

/* ---------- Who is calling ---------- */
function emailOf(req) {
  const h = req.headers;
  let e = String(h['x-ms-client-principal-name'] || '').trim();
  if (!e && h['x-ms-client-principal']) {
    try {
      const p = JSON.parse(Buffer.from(String(h['x-ms-client-principal']), 'base64').toString('utf8'));
      const c = (p.claims || []).find(x => x.typ === 'preferred_username' || x.typ === 'email' || x.typ === 'upn');
      e = (c && c.val) || p.userDetails || '';
    } catch (err) { e = ''; }
  }
  if (!e && process.env.PORT !== '5000') e = env('DEV_USER_EMAIL'); // local development only
  return e.toLowerCase();
}

// admin / ops may write; everyone else reads. An empty team (first start) lets the first writer seed it.
function roleOf(email, doc) {
  const team = Array.isArray(doc.team) ? doc.team : [];
  if (!team.length) return 'bootstrap';
  const mine = team.filter(t => String(t.email || '').toLowerCase() === email);
  if (mine.some(t => t.role === 'Admin')) return 'admin';
  if (mine.some(t => t.role === 'Ops')) return 'ops';
  return 'viewer';
}
const adminSet = doc => (Array.isArray(doc.team) ? doc.team : []).filter(t => t.role === 'Admin').map(t => String(t.email || '').toLowerCase()).sort().filter((x, i, a) => a.indexOf(x) === i).join('|');
const canWrite = r => r === 'admin' || r === 'ops' || r === 'bootstrap';

/* ---------- Helpers ---------- */
const providers = () => ({
  whatsapp: !!(env('WHATSAPP_ACCESS_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID')),
  sms: !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_FROM_NUMBER'))
});

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
  // (body may be a Buffer or a string for non-JSON types)
};

const hits = new Map();
function limited(key) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < 60000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > 300;
}

function readBody(req, limit = 20000) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > limit) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/* ---------- Shared data routes ---------- */
function handleState(req, res, url) {
  load();
  if (loadError) return send(res, 503, { detail: 'The stored data could not be read (' + loadError + '). Nothing was changed.' });
  const since = url.searchParams.get('since');
  if (since !== null && Number(since) === store.version) return send(res, 200, { version: store.version, unchanged: true });
  return send(res, 200, { version: store.version, doc: store.doc });
}

async function handleOps(req, res, email) {
  let body;
  try { body = JSON.parse(await readBody(req, 6000000)); } catch (e) { return send(res, 400, { detail: 'The request is not valid JSON.' }); }
  const bad = validateOps(body.ops);
  if (bad) return send(res, 400, { detail: bad });
  load();
  if (loadError) return send(res, 503, { detail: 'The stored data could not be read (' + loadError + '). Nothing was changed.' });
  const role = roleOf(email, store.doc);
  if (!canWrite(role)) return send(res, 403, { detail: 'Your role is read-only, so your changes were not saved.' });
  if (!body.ops.length) return send(res, 200, { version: store.version, doc: store.doc });
  const next = structuredClone(store.doc);
  try { applyOps(next, body.ops); } catch (e) { return send(res, 400, { detail: 'A change had a bad path.' }); }
  if (role === 'ops' && adminSet(next) !== adminSet(store.doc)) return send(res, 403, { detail: 'Only Admins can change who is an Admin.' });
  if (canon(next) !== canon(store.doc)) {
    store = { version: store.version + 1, doc: next };
    try { await persist(); } catch (e) {
      console.error('Shared data write failed:', e.message);
      return send(res, 500, { detail: 'The data file could not be written (' + e.message + '). The server will retry with the next change.' });
    }
  }
  return send(res, 200, { version: store.version, doc: store.doc });
}

/* ---------- Messaging ---------- */
async function sendWhatsApp(to, body) {
  const id = env('WHATSAPP_PHONE_NUMBER_ID');
  const r = await fetch('https://graph.facebook.com/' + (env('WHATSAPP_API_VERSION') || 'v21.0') + '/' + encodeURIComponent(id) + '/messages', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env('WHATSAPP_ACCESS_TOKEN'), 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/[^\d]/g, ''), type: 'text', text: { body } }),
    signal: AbortSignal.timeout(15000)
  });
  const text = await r.text();
  if (!r.ok) {
    console.error('WhatsApp send failed', r.status, text.slice(0, 300));
    return { ok: false, status: 'Failed', detail: 'WhatsApp answered ' + r.status + ': ' + text.slice(0, 300) };
  }
  return { ok: true, status: 'Sent', detail: 'Accepted by WhatsApp. Delivery is not confirmed by this app.' };
}

async function sendSms(to, body) {
  const sid = env('TWILIO_ACCOUNT_SID');
  const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json', {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(sid + ':' + env('TWILIO_AUTH_TOKEN')).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: '+' + to.replace(/[^\d]/g, ''), From: env('TWILIO_FROM_NUMBER'), Body: body }),
    signal: AbortSignal.timeout(15000)
  });
  const text = await r.text();
  if (!r.ok) {
    console.error('SMS send failed', r.status, text.slice(0, 300));
    return { ok: false, status: 'Failed', detail: 'Twilio answered ' + r.status + ': ' + text.slice(0, 300) };
  }
  return { ok: true, status: 'Sent', detail: 'Accepted by Twilio. Delivery is not confirmed by this app.' };
}

async function handleSend(req, res, email) {
  load();
  if (!canWrite(roleOf(email, store.doc))) return send(res, 403, { ok: false, status: 'Failed', detail: 'Your role is read-only, so you cannot send messages.' });
  let msg;
  try { msg = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, status: 'Failed', detail: 'The request body is not valid JSON.' }); }
  const channel = String(msg.channel || ''), to = String(msg.to || '').trim(), body = String(msg.body || '').trim();
  if (channel === 'email') return send(res, 200, { ok: false, status: 'Not connected', detail: 'Email sending is not connected yet.' });
  if (channel !== 'whatsapp' && channel !== 'sms') return send(res, 400, { ok: false, status: 'Failed', detail: 'Unknown channel.' });
  if (!/^\+?[0-9 ()-]{6,20}$/.test(to)) return send(res, 400, { ok: false, status: 'Failed', detail: 'The phone number looks wrong. Use the international format, for example +39 333 1234567.' });
  if (!body || body.length > 1600) return send(res, 400, { ok: false, status: 'Failed', detail: 'The message is empty or longer than 1600 characters.' });
  if (!live()) return send(res, 200, { ok: false, status: 'Not sent', detail: 'Live sending is switched off on the server. Set MESSAGING_LIVE=true in the app secrets to send for real.' });
  const have = providers();
  if (!have[channel]) {
    const names = channel === 'whatsapp' ? 'WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID' : 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER';
    return send(res, 200, { ok: false, status: 'Not connected', detail: 'Add these secrets to connect ' + (channel === 'whatsapp' ? 'WhatsApp' : 'SMS') + ': ' + names + '.' });
  }
  try {
    return send(res, 200, channel === 'whatsapp' ? await sendWhatsApp(to, body) : await sendSms(to, body));
  } catch (e) {
    console.error('Send error', channel, e.name, e.message);
    return send(res, 200, { ok: false, status: 'Failed', detail: 'Could not reach the provider: ' + e.message });
  }
}

/* ---------- Server ---------- */
// The page: public/index.html when it exists (the single file VibeOps generates on Publish),
// otherwise the app's own ES modules straight from apps/club-circuit-core (no build step needed).
const PUBLIC_DIR = join(process.cwd(), 'public');
const SRC_DIR = join(process.cwd(), 'apps', 'club-circuit-core');
const WEB_DIR = existsSync(join(PUBLIC_DIR, 'index.html')) ? PUBLIC_DIR : SRC_DIR;
const DEPLOYED = process.env.PORT === '5000';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// Local development only: the browser-side stand-in for window.vibeops (VibeOps provides the real one).
const SHIM = '<script>if(!window.vibeops){window.vibeops={preview:false,storage:{' +
  'get:async k=>{try{return JSON.parse(localStorage.getItem("vo:"+k))}catch(e){return null}},' +
  'set:async(k,v)=>{localStorage.setItem("vo:"+k,JSON.stringify(v))},' +
  'remove:async k=>{localStorage.removeItem("vo:"+k)},' +
  'keys:async()=>Object.keys(localStorage).filter(k=>k.startsWith("vo:")).map(k=>k.slice(3))}}}</script>';

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = join(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR + (WEB_DIR.endsWith('/') ? '' : '/')) && file !== WEB_DIR) return send(res, 404, 'Not found', 'text/plain');
  const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase();
  if (!MIME[ext]) return send(res, 404, 'Not found', 'text/plain');
  let data;
  try { data = await readFile(file); } catch (e) { return send(res, 404, 'Not found', 'text/plain'); }
  if (rel === 'index.html' && !DEPLOYED) data = data.toString('utf8').replace('<head>', '<head>' + SHIM);
  return send(res, 200, data, MIME[ext]);
}

load();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    if (path === '/health') return send(res, 200, { status: 'ok' });
    if (path.startsWith('/api/')) {
      const email = emailOf(req);
      if (!email) return send(res, 401, { ok: false, status: 'Failed', detail: 'You are not signed in. Reload the page.' });
      if (limited(email)) return send(res, 429, { ok: false, status: 'Failed', detail: 'Too many requests. Wait a minute.' });
      if (path === '/api/state' && req.method === 'GET') return handleState(req, res, url);
      if (path === '/api/ops' && req.method === 'POST') return handleOps(req, res, email);
      if (path === '/api/status' && req.method === 'GET') return send(res, 200, { ...providers(), live: live() });
      if (path === '/api/send' && req.method === 'POST') return handleSend(req, res, email);
      return send(res, 404, { ok: false, status: 'Failed', detail: 'Not found.' });
    }
    if (path === '/.auth/me' && !DEPLOYED) { // local stand-in for Easy Auth; deployed, the platform answers this
      const e = env('DEV_USER_EMAIL');
      return send(res, 200, e ? [{ user_id: e, user_claims: [{ typ: 'preferred_username', val: e }] }] : []);
    }
    if (req.method !== 'GET') return send(res, 405, 'Method not allowed', 'text/plain');
    return serveStatic(res, path);
  } catch (e) {
    console.error('Request error', e.message);
    send(res, 500, { ok: false, status: 'Failed', detail: 'Server error.' });
  }
}).listen(PORT, HOST, () => console.log('listening on http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT + ', data in ' + DATA_DIR));
