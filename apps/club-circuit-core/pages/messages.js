import { state, save, uid, guestById, raceExps, attending, isIn } from '../store.js';
import { h, field, openDialog, closeX } from '../ui.js';
import { channels, channelList, loadProviderStatus } from '../channels.js';
import { isLate } from '../clock.js';
import { myRecord, currentEmail, role } from '../auth.js';

const M = () => state.messages;
const mine = key => M()[key].filter(x => x.race === state.ui.race);
const when = ms => (ms ? new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'now');
const tplOf = id => M().templates.find(t => t.id === id);
const MERGE = ['first_name', 'day', 'time', 'meeting_point', 'experience_name', 'host_name', 'host_phone', 'pickup_location', 'feedback_link'];

const TRIGGERS = {
  before_experience: 'Before experience',
  before_pickup: 'Before pickup',
  checked_in: 'When a guest is checked in',
  late: 'When a guest is late for check-in'
};

const atMs = (date, time, minutes) => new Date(date + 'T' + (time || '00:00') + ':00').getTime() - (minutes || 0) * 60000;
const toM = t => { const [a, b] = (t || '00:00').split(':').map(Number); return a * 60 + b; };
const who = () => { const r = myRecord(); return r ? r.name : (currentEmail() || 'Admin'); };

function inQuiet(d) {
  const S = M().settings;
  const n = d.getHours() * 60 + d.getMinutes(), a = toM(S.quietStart), b = toM(S.quietEnd);
  return a > b ? (n >= a || n < b) : (n >= a && n < b);
}

function switchRow(title, desc, initial, onChange) {
  let on = !!initial;
  const b = h('button', { type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': title, class: 'switch', onclick: () => { on = !on; b.setAttribute('aria-checked', on ? 'true' : 'false'); onChange(on); } }, h('i'));
  return h('div', { class: 'switchrow' }, h('div', {}, h('div', { class: 'st' }, title), desc ? h('div', { class: 'mute', style: 'font-size:12px;margin-top:2px' }, desc) : null), b);
}

const empty = (title, sub) => h('div', { class: 'dashed' }, h('strong', {}, title), h('span', { class: 'mute' }, sub));

/* ---------- Merge fields ---------- */
function fill(text, g, tg) {
  const host = state.team.find(t => t.id === g.hostId) || {};
  const day = tg.day ? tg.day.label : '';
  const v = {
    first_name: g.name.split(' ')[0], day, time: tg.time || '', meeting_point: (tg.exp && tg.exp.meetingPoint) || '', experience_name: tg.exp ? tg.exp.type : '',
    host_name: host.name || '', host_phone: host.phone || '', pickup_location: tg.run ? tg.run.pickup : '', feedback_link: M().settings.feedbackLink || ''
  };
  const old = { name: g.name, company: g.company || '', day, time: tg.time || '', flight: g.flight || '', pax: g.pax };
  return text.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in old ? old[k] : m)).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
}

function pickBody(t, g) {
  const wantIt = (g.language || t.defaultLang || 'English').toLowerCase() === 'italian';
  if (wantIt && (t.bodyIt || '').trim()) return { body: t.bodyIt, lang: 'Italian', flagged: false };
  return { body: t.bodyEn || '', lang: 'English', flagged: wantIt };
}

/* ---------- Templates ---------- */
function templateDialog(t, ctx) {
  const isNew = !t;
  const x = t || { id: uid('t'), race: state.ui.race, name: '', purpose: state.options.messagePurposes[0] || 'Other', channel: 'whatsapp', defaultLang: 'English', bodyEn: '', bodyIt: '', subject: '' };
  const name = h('input', { value: x.name, placeholder: 'Experience reminder' });
  const purposes = [...state.options.messagePurposes]; if (x.purpose && !purposes.includes(x.purpose)) purposes.push(x.purpose);
  const purpose = h('select', {}, purposes.map(p => h('option', { value: p, selected: p === x.purpose }, p)));
  const channel = h('select', {}, channelList.map(([k, c]) => h('option', { value: k, selected: k === x.channel }, c.label)));
  const langs = [...new Set(['English', 'Italian', ...state.options.languages])];
  const defLang = h('select', {}, langs.map(l => h('option', { value: l, selected: l === x.defaultLang }, l)));
  const en = h('textarea', { rows: 5, 'aria-label': 'English body' }, x.bodyEn || '');
  const it = h('textarea', { rows: 5, 'aria-label': 'Italian body' }, x.bodyIt || '');
  const insert = f => {
    const s = en.selectionStart == null ? en.value.length : en.selectionStart, e = en.selectionEnd == null ? s : en.selectionEnd;
    en.value = en.value.slice(0, s) + '{' + f + '}' + en.value.slice(e);
    en.focus(); en.selectionStart = en.selectionEnd = s + f.length + 2;
  };
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'Create a message template' : 'Edit message template' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('div', { class: 'eyebrow' }, isNew ? 'New template' : 'Edit template'),
    h('h2', { style: 'font-size:26px;margin:6px 0 16px' }, isNew ? 'Create a message template' : 'Edit message template'),
    h('div', { class: 'stack' },
      h('label', {}, 'Name', name),
      h('div', { class: 'two-col' }, h('label', {}, 'Purpose', purpose), h('label', {}, 'Channel', channel)),
      h('label', {}, 'Default language', defLang),
      h('div', {}, h('div', { class: 'eyebrow', style: 'font-size:11px;margin-bottom:10px' }, 'Merge fields'),
        h('div', { class: 'mergechips' }, MERGE.map(f => h('button', { type: 'button', class: 'mergechip', onclick: () => insert(f) }, '{' + f + '}'))),
        h('p', { class: 'mute', style: 'font-size:12px;margin:10px 0 0;text-transform:none;letter-spacing:0' }, 'Fields are added to the English body.')),
      h('label', { class: 'bodybox' }, 'English body', en),
      h('label', { class: 'bodybox' }, 'Italian body', it, h('span', { class: 'hintwarn' }, 'Without an Italian body, Italian guests receive the English text and the queue flags it.'))),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (M().rules.some(r => r.templateId === x.id)) { alert('A rule uses this template. Change or delete the rule first.'); return; } if (confirm('Delete this template?')) { M().templates = M().templates.filter(y => y !== t); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Close'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim()) { alert('Give the template a name.'); return; }
          if (!en.value.trim()) { alert('Write the English text first.'); return; }
          Object.assign(x, { name: name.value.trim(), purpose: purpose.value, channel: channel.value, defaultLang: defLang.value, bodyEn: en.value.trim(), bodyIt: it.value.trim() });
          if (isNew) M().templates.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  openDialog(dlg);
  name.focus();
}

function templates(ctx) {
  const list = mine('templates');
  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('div', {}, h('div', { class: 'eyebrow', style: 'font-size:11px' }, 'Templates'), h('div', { class: 'mute', role: 'status' }, list.length + ' template' + (list.length === 1 ? '' : 's') + ' for this event')),
      h('button', { class: 'primary', style: 'padding:14px 22px', onclick: () => templateDialog(null, ctx) }, 'New template')),
    list.length ? list.map(t => h('div', { class: 'card' },
      h('div', { class: 'toolbar', style: 'margin:0 0 8px' },
        h('div', {}, h('strong', {}, t.name), h('span', { class: 'pill', style: 'margin-left:8px' }, t.purpose || 'Other'), h('span', { class: 'pill', style: 'margin-left:6px' }, (channels[t.channel] || { label: t.channel }).label),
          h('span', { class: 'pill green', style: 'margin-left:6px' }, 'EN'), h('span', { class: 'pill' + ((t.bodyIt || '').trim() ? ' green' : ' warn'), style: 'margin-left:6px' }, (t.bodyIt || '').trim() ? 'IT' : 'IT missing')),
        h('button', { onclick: () => templateDialog(t, ctx) }, 'Edit')),
      h('div', { class: 'mute', style: 'white-space:pre-wrap' }, (t.bodyEn || '').slice(0, 220) + ((t.bodyEn || '').length > 220 ? '\u2026' : '')))) :
      empty('No templates yet', 'Create the first message template, in English and Italian.'));
}

/* ---------- Rules ---------- */
function ruleDialog(r, ctx) {
  const isNew = !r;
  const x = r || { id: uid('ru'), race: state.ui.race, name: '', templateId: '', trigger: 'before_experience', minutes: 60, expType: '', smsAfter: 10, quiet: false, active: true };
  let quiet = !!x.quiet, active = x.active !== false;
  const name = h('input', { value: x.name, placeholder: 'Experience reminder' });
  const tpl = h('select', {}, h('option', { value: '' }, 'Choose a template'), mine('templates').map(t => h('option', { value: t.id, selected: t.id === x.templateId }, t.name)));
  const trig = h('select', { onchange: () => sync() }, Object.entries(TRIGGERS).map(([k, l]) => h('option', { value: k, selected: k === x.trigger }, l)));
  const mins = h('input', { type: 'number', min: 0, value: x.minutes });
  const minsBox = h('label', {}, 'Minutes before', mins, h('span', { class: 'hint' }, 'Counted back from the start time.'));
  const exp = h('select', {}, h('option', { value: '' }, 'Every experience'), state.options.expTypes.map(t => h('option', { value: t.name, selected: t.name === x.expType }, t.name)));
  const expBox = h('label', {}, 'Which experience', exp);
  const sms = h('input', { type: 'number', min: 0, value: x.smsAfter });
  function sync() { const t = trig.value; minsBox.style.display = t === 'before_experience' || t === 'before_pickup' ? '' : 'none'; expBox.style.display = t === 'before_experience' ? '' : 'none'; }
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'New rule' : 'Edit rule' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('div', { class: 'eyebrow' }, isNew ? 'New rule' : 'Edit rule'),
    h('h2', { style: 'font-size:26px;margin:6px 0 16px' }, 'When should this go out?'),
    h('div', { class: 'stack' },
      h('label', {}, 'Name', name), h('label', {}, 'Template', tpl), h('label', {}, 'Trigger', trig), minsBox, expBox,
      h('label', {}, 'SMS fallback after (minutes)', sms, h('span', { class: 'hint' }, 'If WhatsApp is not confirmed in this time, the same text goes by SMS. Zero turns the fallback off.')),
      switchRow('Send during quiet hours', 'Only for messages that cannot wait until morning.', quiet, v => { quiet = v; }),
      switchRow('Rule active', '', active, v => { active = v; })),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this rule?')) { M().rules = M().rules.filter(y => y !== r); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Close'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim()) { alert('Give the rule a name.'); return; }
          if (!tpl.value) { alert('Choose a template.'); return; }
          Object.assign(x, { name: name.value.trim(), templateId: tpl.value, trigger: trig.value, minutes: Math.max(0, +mins.value || 0), expType: exp.value, smsAfter: Math.max(0, +sms.value || 0), quiet, active });
          if (isNew) M().rules.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  sync();
  openDialog(dlg);
  name.focus();
}

const ruleText = r => {
  const t = tplOf(r.templateId);
  const when_ = r.trigger === 'before_experience' ? r.minutes + ' min before ' + (r.expType || 'every experience') : r.trigger === 'before_pickup' ? r.minutes + ' min before pickup' : TRIGGERS[r.trigger];
  return [t ? 'Template: ' + t.name : 'Template missing', when_, t && t.channel === 'whatsapp' && r.smsAfter ? 'SMS after ' + r.smsAfter + ' min' : null, r.quiet ? 'Also in quiet hours' : null].filter(Boolean).join(' \u00b7 ');
};

function rules(ctx) {
  const list = mine('rules');
  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('div', {}, h('div', { class: 'eyebrow', style: 'font-size:11px' }, 'Rules'), h('div', { class: 'mute', role: 'status' }, list.length + ' rule' + (list.length === 1 ? '' : 's') + '. Each one only creates drafts for the send queue.')),
      h('button', { class: 'primary', style: 'padding:14px 22px', onclick: () => ruleDialog(null, ctx) }, 'New rule')),
    list.length ? list.map(r => h('div', { class: 'card' }, h('div', { class: 'toolbar', style: 'margin:0' },
      h('div', {}, h('strong', {}, r.name), h('div', { class: 'mute' }, ruleText(r))),
      h('div', { class: 'row', style: 'margin:0;align-items:center' },
        h('button', { type: 'button', role: 'switch', 'aria-checked': r.active ? 'true' : 'false', 'aria-label': 'Rule active: ' + r.name, class: 'switch', onclick: () => { r.active = !r.active; save(); ctx.rerender(); } }, h('i')),
        h('button', { onclick: () => ruleDialog(r, ctx) }, 'Edit'))))) :
      empty('No rules yet', 'Link a template to a trigger, and the queue fills itself for the people it concerns.'));
}

/* ---------- Queue ---------- */
function targets(rule) {
  const out = [];
  if (rule.trigger === 'before_experience') {
    raceExps().filter(e => !rule.expType || e.type === rule.expType).forEach(e => {
      const day = state.days.find(d => d.id === e.day);
      if (!day) return;
      e.bookings.filter(b => b.status !== 'Cancelled').forEach(b => {
        const g = guestById(b.guestId);
        if (g && !g.archived) out.push({ g, key: rule.id + '|' + g.id + '|' + e.id, dueMs: atMs(day.date, e.start, rule.minutes), day, time: e.start, exp: e });
      });
    });
  } else if (rule.trigger === 'before_pickup') {
    state.transport.runs.filter(r => r.race === state.ui.race).forEach(run => {
      const day = state.days.find(d => d.id === run.day);
      const t = run.pickupTime || run.start;
      if (!day || !t) return;
      (run.passengers || []).filter(p => p.kind === 'guest').forEach(p => {
        const g = guestById(p.id);
        if (g && !g.archived) out.push({ g, key: rule.id + '|' + g.id + '|' + run.id, dueMs: atMs(day.date, t, rule.minutes), day, time: t, run });
      });
    });
  } else {
    const day = state.days.find(d => d.id === state.ui.day);
    if (!day) return out;
    const list = rule.trigger === 'checked_in' ? attending(day.id).filter(g => isIn(g, day.id)) : attending(day.id).filter(g => isLate(g, day));
    list.forEach(g => out.push({ g, key: rule.id + '|' + g.id + '|' + rule.trigger + '|' + day.id, dueMs: Date.now(), day, time: g.time || '' }));
  }
  return out;
}

// Creates drafts for every active rule. A draft is never created twice, and nothing is sent by this.
function generateDrafts() {
  // Read-only people must not create drafts: the server would refuse them and the page would retry forever.
  if (role() === 'viewer' || role() === 'host') return 0;
  let added = 0;
  const floor = Date.now() - 864e5;
  mine('rules').filter(r => r.active).forEach(rule => {
    const t = tplOf(rule.templateId);
    if (!t) return;
    targets(rule).forEach(tg => {
      if (tg.dueMs < floor) return;
      if (M().queue.some(q => q.key === tg.key) || M().log.some(l => l.key === tg.key)) return;
      const pb = pickBody(t, tg.g);
      M().queue.push({
        id: 'q_' + tg.key, race: state.ui.race, key: tg.key, ruleId: rule.id, ruleName: rule.name, templateId: t.id, templateName: t.name, channel: t.channel,
        lang: pb.lang, flagged: pb.flagged, guestId: tg.g.id, guestName: tg.g.name, to: tg.g[(channels[t.channel] || channels.email).recipientField] || '',
        subject: t.name, body: fill(pb.body, tg.g, tg), dueMs: tg.dueMs, status: 'pending', quiet: !!rule.quiet
      });
      added++;
    });
  });
  if (added) save();
  return added;
}

async function sendOne(q) {
  const S = M().settings;
  if (inQuiet(new Date()) && !S.override && !q.quiet) return 'held';
  const me = myRecord();
  const testTo = q.channel === 'email' ? ((me && me.email) || currentEmail()) : ((me && me.phone) || S.testNumber);
  if (S.test && !testTo) return 'notest';
  const to = S.test ? testTo : q.to;
  if (!to) return 'norecipient';
  const res = await (channels[q.channel] || channels.email).send({ ...q, to });
  if (res.ok) M().queue = M().queue.filter(x => x !== q);
  else { q.status = 'pending'; q.lastError = res.status + ': ' + res.detail; }
  M().log.unshift({ id: uid('l'), race: q.race, at: new Date().toISOString(), channel: q.channel, to, intendedTo: q.to, test: S.test, guest: q.guestName, subject: q.subject, status: res.status, detail: res.detail, key: q.key, approvedBy: q.approvedBy });
  return res.ok ? 'sent' : 'failed';
}

function report(results) {
  const n = k => results.filter(r => r === k).length;
  const msg = [];
  if (n('sent')) msg.push(n('sent') + ' sent' + (window.vibeops && window.vibeops.preview ? ' (simulated)' : ''));
  if (n('failed')) msg.push(n('failed') + ' not sent (see the Log for the reason)');
  if (n('held')) msg.push(n('held') + ' held for quiet hours');
  if (n('norecipient')) msg.push(n('norecipient') + ' without a phone or email');
  if (results.includes('notest')) msg.push('test mode is on: add your number first');
  alert(msg.join('; ') + '.');
}

function queue(ctx) {
  const S = M().settings;
  generateDrafts();
  const items = mine('queue').sort((a, b) => (a.dueMs || 0) - (b.dueMs || 0));
  const now = Date.now();
  const due24 = items.filter(q => (q.dueMs || 0) <= now + 864e5).length;
  const pending = items.filter(q => q.status !== 'approved').length;
  const me = myRecord();

  const num = (label, key, type, hint) => h('label', {}, label, h('input', { type: type || 'text', value: S[key] || '', placeholder: type ? '' : '+39 ...', onchange: e => { S[key] = e.target.value.trim(); save(); } }), hint ? h('span', { class: 'hint' }, hint) : null);
  const chips = h('div', { class: 'row', style: 'margin:14px 0 8px;border-top:1px solid var(--line);padding-top:14px' });
  const drawChips = () => chips.replaceChildren(...[['whatsapp', 'WhatsApp'], ['sms', 'SMS fallback'], ['email', 'Email']].map(([k, l]) => h('span', { class: 'pill ' + (channels[k].connected ? 'green' : 'warn') }, l + (channels[k].connected ? ' connected' : ' not connected'))));
  drawChips();
  loadProviderStatus().then(s => { if (s) drawChips(); });
  const panel = h('div', { class: 'card', style: 'padding:20px' },
    h('div', { class: 'switchrow', style: 'border:0;padding:0' },
      h('div', {}, h('div', { class: 'st' }, S.test ? 'Test mode is on' : 'Test mode is off'), h('div', { class: 'mute', style: 'font-size:12px;margin-top:2px' }, 'Every message goes only to the approving admin\u2019s own number, never to a guest.')),
      h('button', { type: 'button', role: 'switch', 'aria-checked': S.test ? 'true' : 'false', 'aria-label': 'Test mode', class: 'switch', onclick: () => { S.test = !S.test; save(); ctx.rerender(); } }, h('i'))),
    h('div', { class: 'two-col', style: 'margin-top:14px;align-items:end' }, num('Your number for test mode', 'testNumber', null, 'Your staff record phone is used first' + (me && me.phone ? ' (' + me.phone + ')' : '') + ', this number is the fallback.'), num('Feedback link (for {feedback_link})', 'feedbackLink')),
    h('div', { class: 'two-col', style: 'margin-top:12px' }, num('Quiet hours start', 'quietStart', 'time'), num('Quiet hours end', 'quietEnd', 'time')),
    h('div', { style: 'margin-top:12px' }, switchRow('Admin override', 'Allow approved messages to go out during quiet hours.', S.override, v => { S.override = v; save(); })),
    chips,
    h('p', { class: 'mute', style: 'font-size:12px;margin:0' }, 'Add the provider credentials in the app secrets: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER. Nothing is ever typed into a page. Also set MESSAGING_LIVE to true to switch real sending on. In the preview sending is simulated; in the deployed app a message is only sent when MESSAGING_LIVE is true and the provider\u2019s secrets are set. The SMS fallback after N minutes is not automatic yet.'));

  const card = q => {
    const approved = q.status === 'approved';
    return h('div', { class: 'card' },
      h('div', { class: 'toolbar', style: 'margin:0 0 6px' },
        h('div', {}, h('strong', {}, q.guestName), h('span', { class: 'pill', style: 'margin-left:8px' }, (channels[q.channel] || { label: q.channel }).label), q.lang ? h('span', { class: 'pill', style: 'margin-left:6px' }, q.lang) : null,
          approved ? h('span', { class: 'pill green', style: 'margin-left:6px' }, 'Approved by ' + (q.approvedBy || '')) : h('span', { class: 'pill warn', style: 'margin-left:6px' }, 'Waiting for approval'),
          h('div', { class: 'mute' }, 'Due ' + when(q.dueMs) + ' \u00b7 ' + [q.ruleName, q.templateName].filter(Boolean).join(' \u00b7 ') + (q.to ? ' \u00b7 to ' + q.to : ''))),
        h('div', { class: 'row', style: 'margin:0' },
          approved ? h('button', { onclick: () => { q.status = 'pending'; delete q.approvedBy; save(); ctx.rerender(); } }, 'Unapprove')
            : h('button', { class: 'primary', onclick: () => { if (!q.to && !S.test) { alert('This guest has no ' + ((channels[q.channel] || {}).recipientField === 'email' ? 'email address' : 'phone number') + '. Add it in Guests, or turn test mode on.'); return; } q.status = 'approved'; q.approvedBy = who(); q.approvedAt = Date.now(); save(); ctx.rerender(); } }, 'Approve'),
          approved && (q.dueMs || 0) > now ? h('button', { onclick: async () => { const r = await sendOne(q); report([r]); ctx.rerender(); } }, 'Send now') : null,
          h('button', { class: 'danger', onclick: () => { M().queue = M().queue.filter(x => x !== q); M().log.unshift({ id: uid('l'), race: q.race, at: new Date().toISOString(), channel: q.channel, to: q.to, guest: q.guestName, subject: q.subject, status: 'Rejected', detail: 'Rejected by ' + who(), key: q.key }); save(); ctx.rerender(); } }, 'Reject'))),
      q.flagged ? h('div', { class: 'flag warn' }, 'Italian guest, but the template has no Italian text: the English text is used.') : null,
      q.lastError ? h('div', { class: 'flag' }, 'Last attempt failed. ' + q.lastError) : null,
      !q.to ? h('div', { class: 'flag warn' }, 'No ' + ((channels[q.channel] || {}).recipientField === 'email' ? 'email address' : 'phone number') + ' for this guest' + (S.test ? ' (fine in test mode: it goes to your number).' : '. Add it in Guests.')) : null,
      h('details', {}, h('summary', {}, 'Read or edit the message'),
        h('textarea', { rows: 5, style: 'width:100%', 'aria-label': 'Message text', onchange: e => { q.body = e.target.value; save(); } }, q.body)));
  };

  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('div', {}, h('div', { class: 'eyebrow', style: 'font-size:11px' }, 'Send queue'), h('div', { class: 'mute', role: 'status' }, due24 + ' due in the next 24 hours \u00b7 ' + pending + ' waiting for approval. Nothing sends without a person approving it.')),
      h('div', { class: 'row', style: 'margin:0' },
        h('button', { class: 'pillbtn', onclick: () => { const n = generateDrafts(); ctx.rerender(); if (!n) alert('No new drafts. The queue is up to date.'); } }, 'Refresh queue'),
        h('button', {
          class: 'primary', style: 'padding:14px 22px', onclick: async () => {
            const due = mine('queue').filter(q => q.status === 'approved' && (q.dueMs || 0) <= Date.now());
            if (!due.length) { alert('Nothing approved is due yet.'); return; }
            const results = [];
            for (const q of due) { const r = await sendOne(q); results.push(r); if (r === 'notest') break; }
            save(); report(results); ctx.rerender();
          }
        }, 'Send due now'))),
    panel,
    items.length ? items.map(card) : empty('Nothing in the queue', 'Add an active rule, then refresh: drafts appear here for a person to approve.'));
}

/* ---------- Log ---------- */
function log() {
  const rows = mine('log');
  return h('div', {},
    h('div', { class: 'toolbar' }, h('div', {}, h('div', { class: 'eyebrow', style: 'font-size:11px' }, 'Log'), h('div', { class: 'mute' }, rows.length + ' message' + (rows.length === 1 ? '' : 's') + ' sent or rejected for this event'))),
    rows.length ? h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['When', 'Channel', 'To', 'Guest', 'Message', 'Status'].map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(l => h('tr', {},
        h('td', {}, new Date(l.at).toLocaleString('en-GB')), h('td', {}, (channels[l.channel] || { label: l.channel }).label),
        h('td', {}, l.to || '', l.test ? h('div', { class: 'mute', style: 'font-size:12px' }, 'test mode, meant for ' + (l.intendedTo || 'the guest')) : null),
        h('td', {}, l.guest || ''), h('td', {}, l.subject || ''),
        h('td', {}, h('span', { class: 'pill ' + (['Rejected', 'Failed', 'Not sent', 'Not connected'].includes(l.status) ? 'red' : 'green'), title: l.detail }, l.status)))))))) :
      empty('Nothing in the log yet', 'Every approved and sent message, and every rejection, is recorded here.'));
}

export const messagePages = [
  { path: 'templates', label: 'Templates', render: templates },
  { path: 'rules', label: 'Rules', render: rules },
  { path: 'queue', label: 'Send queue', render: queue },
  { path: 'log', label: 'Log', render: log }
];
