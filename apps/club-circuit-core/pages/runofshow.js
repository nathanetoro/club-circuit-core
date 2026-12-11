import { state, save, uid, raceDays, raceTeam, showOwners, scope, audiences } from '../store.js';
import { h, table, toMin } from '../ui.js';
import { fmtDate } from '../clock.js';
import { currentEmail } from '../auth.js';

const curDay = () => { const ds = raceDays(); return ds.find(d => d.id === state.ui.day) || ds[0]; };
const dayItems = day => state.show.filter(s => s.race === state.ui.race && s.day === day.id && (!scope.host || s.audience === 'All staff')).sort((a, b) => a.start.localeCompare(b.start));
const pad = n => String(n).padStart(2, '0');
const statusClass = s => (s === 'Done' ? ' green' : s === 'Delayed' ? ' red' : '');

export function runOfShowSubtitle() {
  const r = state.races.find(x => x.id === state.ui.race);
  return r.name + (r.start ? ' \u00b7 ' + fmtDate(r.start) + ' \u2013 ' + fmtDate(r.end) + ' ' + r.end.slice(0, 4) : '');
}

function dayPills(ctx) {
  return h('div', { class: 'daypills ol dates noprint', role: 'group', 'aria-label': 'Day' },
    raceDays().map(d => h('button', { 'aria-pressed': d.id === state.ui.day ? 'true' : 'false', onclick: () => { state.ui.day = d.id; save(); ctx.rerender(); } }, h('span', {}, d.label), h('small', {}, fmtDate(d.date)))));
}

/* ---------- Add / edit item ---------- */
function itemDialog(s, ctx) {
  const isNew = !s;
  const x = s || { id: uid('s'), race: state.ui.race, day: state.ui.day, title: '', location: '', start: '', end: '', category: state.options.showCategories[0] || '', status: state.options.showStatuses[0] || '', audience: 'All staff', ownerIds: [], notes: '', locked: false };
  const opt = (list, cur) => { const l = [...list]; if (cur && !l.includes(cur)) l.push(cur); return l.map(v => h('option', { value: v, selected: v === cur }, v)); };

  const title = h('input', { value: x.title, 'aria-label': 'Activity' });
  const day = h('select', { 'aria-label': 'Day' }, raceDays().map(d => h('option', { value: d.id, selected: d.id === x.day }, d.label)));
  const loc = h('input', { value: x.location || '', 'aria-label': 'Location' });
  const start = h('input', { type: 'time', value: x.start });
  const end = h('input', { type: 'time', value: x.end });
  const cat = h('select', {}, opt(state.options.showCategories, x.category));
  const status = h('select', {}, opt(state.options.showStatuses, x.status));
  const aud = h('select', {}, opt(audiences(), x.audience));
  const team = raceTeam();
  const ownerChecks = team.map(t => ({ t, el: h('input', { type: 'checkbox', checked: (x.ownerIds || []).includes(t.id) }) }));
  const notes = h('textarea', { rows: 3 }, x.notes || '');
  const locked = h('input', { type: 'checkbox', checked: !!x.locked });
  const saveBtn = h('button', { class: 'primary', type: 'button', style: 'padding:14px 22px' }, 'Save changes');
  const valid = () => !!(title.value.trim() && start.value && end.value);
  const refresh = () => { saveBtn.disabled = !valid(); };
  [title, start, end].forEach(el => el.addEventListener('input', refresh));

  const dlg = h('dialog', { class: 'dlg dlg2 plain', 'aria-label': isNew ? 'Add item' : 'Edit item' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() },
    h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7'),
    h('h2', { style: 'margin:0 0 16px' }, isNew ? 'Add item' : 'Edit item'),
    h('div', { class: 'stack' },
      h('label', {}, 'Activity', title),
      h('div', { class: 'two-col' }, h('label', {}, 'Day', day), h('label', {}, 'Location', loc)),
      h('div', { class: 'two-col' }, h('label', {}, 'Start', start), h('label', {}, 'End', end)),
      h('div', { class: 'two-col' }, h('label', {}, 'Category', cat), h('label', {}, 'Status', status)),
      h('label', {}, 'Audience', aud),
      h('div', {}, h('div', { style: 'font-weight:700;margin-bottom:6px' }, 'Owners'),
        team.length ? h('div', { class: 'checks' }, ownerChecks.map(c => h('label', { style: 'flex-direction:row;align-items:center;gap:6px;font-weight:500' }, c.el, c.t.name))) : h('p', { class: 'mute', style: 'margin:0' }, 'Add staff in Settings to give an item an owner.')),
      h('label', {}, 'Notes', notes),
      h('label', { class: 'lockrow' }, 'Locked \u00b7 fixed time, never shifted', locked)),
    h('div', { class: 'row', style: 'margin:20px 0 0;align-items:center' }, saveBtn,
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-left:auto', onclick: () => { if (confirm('Delete this item?')) { state.show = state.show.filter(y => y !== s); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'))));
  saveBtn.addEventListener('click', () => {
    if (!valid()) return;
    if (toMin(end.value) <= toMin(start.value)) { alert('The end time must be after the start time.'); return; }
    Object.assign(x, { title: title.value.trim(), day: day.value, location: loc.value.trim(), start: start.value, end: end.value, category: cat.value, status: status.value, audience: aud.value, ownerIds: ownerChecks.filter(c => c.el.checked).map(c => c.t.id), notes: notes.value.trim(), locked: locked.checked });
    if (isNew) state.show.push(x);
    save(); dlg.close(); ctx.rerender();
  });
  refresh();
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  title.focus();
}

/* ---------- Timeline ---------- */
let printMode = 'full';

function printBlock(day) {
  const staff = printMode === 'staff';
  const items = dayItems(day).filter(s => !staff || s.audience === 'All staff');
  const head = staff ? ['Time', 'Activity', 'Location', 'Category', 'Owners'] : ['Time', 'Activity', 'Location', 'Category', 'Audience', 'Owners', 'Status', 'Notes'];
  return h('div', { class: 'print-only' },
    h('h1', {}, 'Run of show \u2013 ' + (staff ? 'staff version' : 'full version')),
    h('p', {}, runOfShowSubtitle() + ' \u00b7 ' + day.label + ' ' + day.date),
    table(head, items.map(s => {
      const base = [s.start + '\u2013' + s.end, (s.locked ? '\ud83d\udd12 ' : '') + s.title, s.location || '', s.category || ''];
      return staff ? [...base, showOwners(s)] : [...base, s.audience || '', showOwners(s), s.status || '', s.notes || ''];
    })));
}

function timeline(ctx) {
  const day = curDay();
  const items = dayItems(day);
  const doPrint = mode => { printMode = mode; ctx.rerender(); window.print(); };
  return h('div', {},
    h('div', { class: 'screen-only' },
      h('div', { class: 'toolbar noprint' },
        h('span', { class: 'mute', role: 'status' }, items.length + ' item' + (items.length === 1 ? '' : 's') + ' on ' + day.label),
        h('div', { class: 'row', style: 'margin:0' },
          h('button', { onclick: () => doPrint('staff') }, '\u2193 Staff PDF'),
          h('button', { onclick: () => doPrint('full') }, '\u2193 Full PDF'),
          h('button', { class: 'primary', onclick: () => itemDialog(null, ctx) }, '+ Add item'))),
      dayPills(ctx),
      h('div', { style: 'height:18px' }),
      items.length ? h('div', { class: 'card' }, table(['Time', 'Activity', 'Location', 'Category', 'Audience', 'Owners', 'Status', ''], items.map(s => [
        s.start + '\u2013' + s.end,
        h('div', {}, h('strong', {}, (s.locked ? '\ud83d\udd12 ' : '') + s.title), s.notes ? h('div', { class: 'mute' }, s.notes) : null),
        s.location || '', s.category || '', s.audience || '', showOwners(s) || '\u2014',
        h('select', { 'aria-label': 'Status of ' + s.title, onchange: e => { s.status = e.target.value; save(); ctx.rerender(); } }, [...state.options.showStatuses, ...(state.options.showStatuses.includes(s.status) ? [] : [s.status])].map(v => h('option', { value: v, selected: v === s.status }, v))),
        h('button', { onclick: () => itemDialog(s, ctx) }, 'Edit')]))) :
        h('div', { class: 'card empty' }, 'Nothing on ' + day.label + ' yet. Add the first item and it will appear in the timeline.')),
    printBlock(day));
}

/* ---------- Now & next ---------- */
let mineOnly = false;

function nowNext(ctx) {
  const day = curDay();
  const clock = h('div', { class: 'bigclock', role: 'timer' });
  const body = h('div', {});
  const mineBtn = h('button', { class: 'chip', 'aria-pressed': mineOnly ? 'true' : 'false', onclick: () => { mineOnly = !mineOnly; mineBtn.setAttribute('aria-pressed', mineOnly ? 'true' : 'false'); draw(); } }, 'Mine');

  const card = s => h('div', { class: 'nnitem' },
    h('strong', {}, (s.locked ? '\ud83d\udd12 ' : '') + s.start + '\u2013' + s.end + '  ' + s.title),
    h('div', { class: 'mute' }, [s.location, showOwners(s) && 'Owner: ' + showOwners(s), s.status].filter(Boolean).join(' \u00b7 ')),
    s.notes ? h('div', { class: 'mute' }, s.notes) : null);

  function draw() {
    if (!document.body.contains(clock) && clock.dataset.drawn) { clearInterval(timer); return; }
    clock.dataset.drawn = '1';
    const d = new Date();
    const now = d.getHours() * 60 + d.getMinutes();
    const t = pad(d.getHours()) + ':' + pad(d.getMinutes());
    clock.textContent = t;
    const me = raceTeam().find(u => u.email && u.email.toLowerCase() === currentEmail().toLowerCase());
    let items = dayItems(day);
    if (mineOnly) items = me ? items.filter(s => (s.ownerIds || []).includes(me.id)) : [];
    const current = items.filter(s => toMin(s.start) <= now && now < toMin(s.end));
    const upcoming = items.filter(s => toMin(s.start) > now);
    body.replaceChildren(
      h('div', { class: 'eyebrow', style: 'margin-top:22px' }, 'Happening now'),
      h('div', { class: 'card', style: 'margin-top:8px' }, current.length ? current.map(card) : h('span', { class: 'mute' }, 'Nothing on right now. The next items are below.')),
      h('div', { class: 'sectionlabel' }, 'Next up'),
      upcoming.length ? upcoming.map(card) : h('p', { class: 'mute' }, 'Nothing further today.'),
      h('p', { class: 'mute', style: 'font-size:12px;margin-top:18px' }, t + ' \u00b7 showing ' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' for this day' + (mineOnly && !me ? ' \u00b7 you are not in this event\u2019s Team, so "Mine" is empty' : '')));
  }
  const timer = setInterval(draw, 20000);
  draw();

  return h('div', { class: 'nncol' },
    h('div', { class: 'nnhead' }, h('div', {}, h('div', { class: 'eyebrow' }, 'Right now'), clock, h('div', { class: 'mute' }, day.label)), mineBtn),
    h('div', { style: 'height:14px' }), dayPills(ctx),
    body);
}

export const runOfShowPages = [
  { path: '', label: 'Timeline', render: timeline },
  { path: 'now', label: 'Now & next', render: nowNext }
];
