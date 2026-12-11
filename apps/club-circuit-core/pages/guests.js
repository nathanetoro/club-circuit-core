import { state, save, uid, allRaceGuests, raceDays, raceTeam, attending, syncGuest, isIn } from '../store.js';
import { h, field, table } from '../ui.js';
import { downloadXlsx, readXlsx } from '../xlsx.js';

// Filters of the guest list (kept while you move between tabs)
const S = { q: '', day: '', cat: '', host: '', status: '', noHost: false, noPass: false, archived: false };

const hostName = g => { if (!g.hostId) return ''; const t = state.team.find(x => x.id === g.hostId); return t ? t.name : '(removed)'; };
const curDay = () => { const ds = raceDays(); return ds.find(d => d.id === state.ui.day) || ds[0]; };
const tagsOf = g => (g.tags || []).filter(t => t !== 'None');
const byOrgName = (a, b) => (a.company || '').localeCompare(b.company || '') || a.name.localeCompare(b.name);
const tagPills = g => tagsOf(g).map(t => h('span', { class: 'pill' + (/allerg/i.test(t) ? ' red' : ''), style: 'margin-right:4px' }, t));

/* ---------- CSV helpers ---------- */
function download(filename, rows) {
  const csv = rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: filename });
  document.body.append(a); a.click(); a.remove();
}

function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

function addOption(key, value) {
  if (value && !state.options[key].includes(value)) state.options[key].push(value);
}

function importFile(file, ctx) {
  if (/\.xlsx$/i.test(file.name)) { readXlsx(file).then(rows => importRows(rows, ctx)).catch(e => alert('Could not read the file: ' + e.message + '.')); return; }
  if (/\.xls$/i.test(file.name)) { alert('Please save the file as .xlsx (Excel Workbook) or .csv first.'); return; }
  const rd = new FileReader();
  rd.onload = () => importRows(parseCSV(String(rd.result).replace(/^\ufeff/, '')), ctx);
  rd.readAsText(file);
}

function importRows(rows, ctx) {
  {
    if (rows.length < 2) { alert('The file has no rows.'); return; }
    const head = rows[0].map(x => x.trim().toLowerCase());
    const col = (...names) => head.findIndex(x => names.includes(x));
    const ix = { name: col('name', 'guest', 'full name'), org: col('organisation', 'organization', 'company'), email: col('email'), cat: col('category'), host: col('host'), status: col('status'), pass: col('pass', 'pass number', 'pass_number'), days: col('days', 'day'), tags: col('tags', 'dietary'), notes: col('notes'), lang: col('language', 'preferred language'), phone: col('phone', 'mobile', 'whatsapp') };
    if (ix.name < 0) { alert('The file needs a "name" column.'); return; }
    const days = raceDays();
    let added = 0, skipped = 0;
    rows.slice(1).forEach(r => {
      const get = i => (i >= 0 && r[i] ? r[i].trim() : '');
      const name = get(ix.name);
      if (!name) { skipped++; return; }
      const dl = get(ix.days).split(/[;|]/).map(x => x.trim().toLowerCase()).filter(Boolean);
      let ds = days.filter(d => dl.includes(d.label.toLowerCase()) || dl.includes(d.date) || dl.includes(d.label.slice(0, 3).toLowerCase())).map(d => d.id);
      if (!ds.length) ds = [state.ui.day];
      const hv = get(ix.host).toLowerCase();
      const host = hv ? raceTeam().find(t => t.name.toLowerCase() === hv || t.email.toLowerCase() === hv) : null;
      const tags = get(ix.tags).split(/[;|]/).map(x => x.trim()).filter(x => x && x.toLowerCase() !== 'none');
      const g = { id: uid('g'), race: state.ui.race, name, company: get(ix.org), email: get(ix.email), category: get(ix.cat), hostId: host ? host.id : '', status: get(ix.status) || 'Confirmed', pass: get(ix.pass), days: ds, tags, notes: get(ix.notes), pax: 1, flight: '', time: '', checkins: {}, archived: false, language: get(ix.lang), source: 'Excel import', phone: get(ix.phone) };
      addOption('languages', g.language);
      addOption('categories', g.category); addOption('guestStatus', g.status); tags.forEach(t => addOption('diets', t));
      syncGuest(g); state.guests.push(g); added++;
    });
    save(); ctx.rerender();
    alert('Imported ' + added + ' guest(s)' + (skipped ? ', skipped ' + skipped + ' row(s) with no name' : '') + '. Expected columns: name, organisation, email, category, host, status, pass, days, tags, notes.');
  }
}

/* ---------- Add / edit dialog ---------- */
function guestDialog(g, ctx) {
  const isNew = !g;
  const x = g || { id: uid('g'), race: state.ui.race, name: '', company: '', email: '', category: '', hostId: '', status: 'Confirmed', pass: '', days: [state.ui.day], tags: [], notes: '', pax: 1, flight: '', time: '', checkins: {}, archived: false, language: '', source: 'Manual', phone: '' };
  const name = h('input', { required: true, value: x.name });
  const org = h('input', { value: x.company || '' });
  const email = h('input', { type: 'email', value: x.email || '' });
  const phone = h('input', { value: x.phone || '', placeholder: '+39 ...' });
  const cat = h('select', {}, h('option', { value: '' }, 'No category'), state.options.categories.map(c => h('option', { value: c, selected: c === x.category }, c)));
  const host = h('select', {}, h('option', { value: '' }, 'No host'), raceTeam().map(t => h('option', { value: t.id, selected: t.id === x.hostId }, t.name)));
  const status = h('select', {}, state.options.guestStatus.map(s => h('option', { value: s, selected: s === x.status }, s)));
  const pass = h('input', { value: x.pass || '' });
  const pax = h('input', { type: 'number', min: 1, value: x.pax || 1, style: 'width:80px' });
  const lang = h('select', {}, h('option', { value: '' }, 'Not set'), [...state.options.languages, ...(x.language && !state.options.languages.includes(x.language) ? [x.language] : [])].map(l => h('option', { value: l, selected: l === x.language }, l)));
  const notes = h('textarea', { rows: 3, style: 'width:100%' }, x.notes || '');
  const dayChecks = raceDays().map(d => ({ d, el: h('input', { type: 'checkbox', checked: (x.days || []).includes(d.id) }) }));
  const tagChecks = state.options.diets.filter(t => t !== 'None').map(t => ({ t, el: h('input', { type: 'checkbox', checked: (x.tags || []).includes(t) }) }));

  const dlg = h('dialog', { class: 'dlg wide', 'aria-label': isNew ? 'Add guest' : 'Edit guest' });
  const form = h('form', { onsubmit: e => e.preventDefault() },
    h('h2', {}, isNew ? 'Add guest' : 'Edit guest'),
    h('div', { class: 'fgrid' }, field('Name', name), field('Organisation', org), field('Email', email), field('Phone (WhatsApp / SMS)', phone), field('Category', cat), field('Host (eToro)', host), field('Status', status), field('Pass number', pass), field('Party size', pax), field('Preferred language', lang)),
    h('fieldset', {}, h('legend', {}, 'Days attending'), h('div', { class: 'checks' }, dayChecks.map(c => h('label', {}, c.el, c.d.label)))),
    h('fieldset', {}, h('legend', {}, 'Dietary and access tags'), h('div', { class: 'checks' }, tagChecks.map(c => h('label', {}, c.el, c.t)))),
    h('p', { class: 'mute' }, 'Flights are added in Transport \u2192 Flights. Source: ' + (x.source || 'Manual') + '.'),
    field('Notes', notes),
    h('div', { class: 'row', style: 'margin:14px 0 0' },
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim()) { alert('Name is required.'); return; }
          const ds = dayChecks.filter(c => c.el.checked).map(c => c.d.id);
          if (!ds.length) { alert('Pick at least one day.'); return; }
          Object.assign(x, { name: name.value.trim(), company: org.value.trim(), email: email.value.trim(), phone: phone.value.trim(), category: cat.value, hostId: host.value, status: status.value, pass: pass.value.trim(), pax: +pax.value || 1, language: lang.value, notes: notes.value.trim(), days: ds, tags: tagChecks.filter(c => c.el.checked).map(c => c.t) });
          syncGuest(x);
          if (isNew) state.guests.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'),
      h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      isNew ? null : h('button', { type: 'button', onclick: () => { x.archived = !x.archived; save(); dlg.close(); ctx.rerender(); } }, x.archived ? 'Restore' : 'Archive'),
      isNew ? null : h('button', { type: 'button', class: 'danger', onclick: () => { if (confirm('Delete ' + x.name + ' permanently? Their experience bookings go too.')) { state.guests = state.guests.filter(y => y !== x); state.transport.flights = state.transport.flights.filter(f => f.personId !== x.id); state.experiences.forEach(e => { e.bookings = e.bookings.filter(b => b.guestId !== x.id); }); save(); dlg.close(); ctx.rerender(); } } }, 'Delete')));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- Shared bits ---------- */
function dayPills(ctx) {
  return h('div', { class: 'daypills ol noprint', role: 'group', 'aria-label': 'Day' },
    raceDays().map(d => h('button', { 'aria-pressed': d.id === state.ui.day ? 'true' : 'false', onclick: () => { state.ui.day = d.id; save(); ctx.rerender(); } }, d.label)));
}

const bar = (left, right) => h('div', { class: 'toolbar noprint' }, left, h('div', { class: 'row', style: 'margin:0' }, right));

/* ---------- Guest list ---------- */
function list(ctx) {
  const out = h('div', {});
  const count = h('span', { class: 'mute', role: 'status' });
  const days = raceDays();

  const matches = g => {
    if (S.archived ? !g.archived : g.archived) return false;
    if (S.q) { const t = (g.name + ' ' + (g.company || '') + ' ' + (g.email || '')).toLowerCase(); if (!t.includes(S.q.toLowerCase())) return false; }
    if (S.day && !(g.days || []).includes(S.day)) return false;
    if (S.cat && g.category !== S.cat) return false;
    if (S.host && g.hostId !== S.host) return false;
    if (S.status && g.status !== S.status) return false;
    if (S.noHost && g.hostId) return false;
    if (S.noPass && g.pass) return false;
    return true;
  };

  const draw = () => {
    const rows = allRaceGuests().filter(matches).sort(byOrgName);
    count.textContent = rows.length + ' guest' + (rows.length === 1 ? '' : 's') + ' shown';
    out.replaceChildren(rows.length ? h('div', { class: 'card' }, table(['Guest', 'Organisation', 'Category', 'Host', 'Days', 'Status', 'Pass', 'Tags', ''], rows.map(g => [
      h('div', {}, h('strong', {}, g.name), h('div', { class: 'mute' }, g.email || '')),
      g.company || '', g.category || '', hostName(g),
      (g.days || []).map(id => { const d = state.days.find(y => y.id === id); return d ? d.label.slice(0, 3) : ''; }).join(' \u00b7 '),
      h('span', { class: 'pill' + (g.status === 'Confirmed' ? ' green' : g.status === 'Declined' || g.status === 'Cancelled' ? ' red' : '') }, g.status || ''),
      g.pass || '', tagPills(g),
      h('button', { 'aria-label': 'Edit ' + g.name, onclick: () => guestDialog(g, ctx) }, 'Edit')]))) :
      h('div', { class: 'card empty' }, 'No guests yet. Add one, or import a CSV.'));
  };

  const sel = (label, key, first, opts) => h('select', { 'aria-label': label, onchange: e => { S[key] = e.target.value; draw(); } },
    h('option', { value: '' }, first), opts.map(([v, t]) => h('option', { value: v, selected: v === S[key] }, t)));
  const chip = (label, key) => h('button', { 'aria-pressed': S[key] ? 'true' : 'false', class: 'chip', onclick: e => { S[key] = !S[key]; e.currentTarget.setAttribute('aria-pressed', S[key] ? 'true' : 'false'); draw(); } }, label);
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,text/csv', style: 'display:none', onchange: e => { if (e.target.files[0]) importFile(e.target.files[0], ctx); e.target.value = ''; } });

  draw();
  return h('div', {},
    bar(count, [h('button', { onclick: () => file.click() }, '\u2191 Import'), file, h('button', { class: 'primary', onclick: () => guestDialog(null, ctx) }, '+ Add guest')]),
    h('div', { class: 'card filters' },
      h('input', { type: 'search', class: 'bigsearch', value: S.q, placeholder: 'Search name, organisation or email', 'aria-label': 'Search guests', oninput: e => { S.q = e.target.value; draw(); } }),
      h('div', { class: 'fgrid4' },
        sel('Day', 'day', 'All days', days.map(d => [d.id, d.label])),
        sel('Category', 'cat', 'All categories', state.options.categories.map(c => [c, c])),
        sel('Host', 'host', 'All hosts', raceTeam().map(t => [t.id, t.name])),
        sel('Status', 'status', 'Any status', state.options.guestStatus.map(s => [s, s]))),
      h('div', { class: 'chips' }, chip('No host assigned', 'noHost'), chip('Missing pass number', 'noPass'), chip('Archived', 'archived'))),
    out);
}

/* ---------- Daily list ---------- */
function daily(ctx) {
  const day = curDay();
  const gs = attending(day.id).sort(byOrgName);
  const hosts = new Set(gs.map(g => g.hostId).filter(Boolean));
  const cats = new Set(gs.map(g => g.category).filter(Boolean));
  const passes = gs.filter(g => g.pass).length;
  const rows = gs.map(g => [g.name, g.company || '', g.category || '', hostName(g), g.pass || '', g.status || '', isIn(g, day.id) ? 'Yes' : 'No']);
  return h('div', {},
    bar(dayPills(ctx), [
      h('button', { onclick: () => downloadXlsx('daily-list-' + day.label.toLowerCase() + '.xlsx', 'Daily list ' + day.label, [['Guest', 'Organisation', 'Category', 'Host', 'Pass', 'Status', 'Checked in'], ...rows]) }, '\u2193 Excel'),
      h('button', { onclick: () => window.print() }, '\u2193 PDF')]),
    h('div', { class: 'card' }, h('h3', { style: 'margin:0 0 4px' }, day.label + ': ' + gs.length + ' guest' + (gs.length === 1 ? '' : 's') + ', ' + hosts.size + ' eToro host' + (hosts.size === 1 ? '' : 's')),
      h('div', { class: 'mute' }, cats.size + ' categor' + (cats.size === 1 ? 'y' : 'ies') + ' \u00b7 ' + passes + ' pass number' + (passes === 1 ? '' : 's') + ' recorded')),
    gs.length ? h('div', { class: 'card' }, table(['Guest', 'Organisation', 'Category', 'Host', 'Pass', 'Status', 'Checked in'], rows)) : h('div', { class: 'card empty' }, 'Nobody is attending ' + day.label + ' yet.'));
}

/* ---------- Dietary summary ---------- */
function dietary(ctx) {
  const day = curDay();
  const gs = attending(day.id).filter(g => tagsOf(g).length).sort(byOrgName);
  const rows = gs.map(g => [g.name, g.company || '', tagsOf(g).join('; '), g.notes || '', hostName(g)]);
  return h('div', {},
    bar(dayPills(ctx), [
      h('button', { onclick: () => downloadXlsx('dietary-' + day.label.toLowerCase() + '.xlsx', 'Dietary ' + day.label, [['Guest', 'Organisation', 'Tags', 'Notes', 'Host'], ...rows]) }, '\u2193 Excel'),
      h('button', { onclick: () => window.print() }, '\u2193 PDF')]),
    h('div', { class: 'card' }, h('h3', { style: 'margin:0 0 4px' }, day.label + ': ' + gs.length + ' guest' + (gs.length === 1 ? '' : 's') + ' need' + (gs.length === 1 ? 's' : '') + ' attention'),
      h('div', { class: 'mute' }, gs.length ? 'Allergies are shown in red.' : 'No dietary or access tags recorded for this day.')),
    h('div', { class: 'card' }, gs.length ? table(['Guest', 'Organisation', 'Tags', 'Notes', 'Host'], gs.map(g => [g.name, g.company || '', tagPills(g), g.notes || '', hostName(g)])) : h('div', { class: 'empty' }, 'Nothing recorded for ' + day.label + '.')));
}

/* ---------- Registration desk ---------- */
function registration(ctx) {
  const day = curDay();
  let q = '';
  const out = h('div', {});
  const draw = () => {
    const gs = attending(day.id).filter(g => { const t = (g.name + ' ' + (g.company || '') + ' ' + (g.pass || '')).toLowerCase(); return t.includes(q.toLowerCase()); }).sort((a, b) => a.name.localeCompare(b.name));
    const all = attending(day.id);
    out.replaceChildren(
      h('p', { class: 'mute', role: 'status' }, all.filter(g => isIn(g, day.id)).length + ' of ' + all.length + ' checked in'),
      gs.length ? h('div', { class: 'card' }, table(['Guest', 'Organisation', 'Pass', 'Host', 'Tags', ''], gs.map(g => [
        h('strong', {}, g.name), g.company || '', g.pass || '', hostName(g), tagPills(g),
        h('button', { class: isIn(g, day.id) ? '' : 'primary', onclick: () => { g.checkins = g.checkins || {}; if (g.checkins[day.id]) delete g.checkins[day.id]; else g.checkins[day.id] = true; save(); draw(); } }, isIn(g, day.id) ? 'Undo check-in' : 'Check in')]))) :
        h('div', { class: 'card empty' }, all.length ? 'No guest matches your search.' : 'Nobody is attending ' + day.label + ' yet.'));
  };
  draw();
  return h('div', {}, bar(dayPills(ctx), null),
    h('input', { type: 'search', class: 'bigsearch', placeholder: 'Search a guest by name, organisation or pass', 'aria-label': 'Search a guest', style: 'margin-bottom:14px', oninput: e => { q = e.target.value; draw(); } }),
    out);
}

export const guestPages = [
  { path: '', label: 'Guest list', render: list },
  { path: 'daily', label: 'Daily list', render: daily },
  { path: 'dietary', label: 'Dietary summary', render: dietary },
  { path: 'registration', label: 'Registration desk', render: registration }
];
