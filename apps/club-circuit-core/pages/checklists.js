import { state, save, uid, raceGuests, raceDays, raceTeam } from '../store.js';
import { h, field, table, closeX, openDialog } from '../ui.js';
import { fmtDate } from '../clock.js';
import { accreditation, deliveries } from './ticketing.js';

const staffName = id => (state.team.find(t => t.id === id) || {}).name || '';

/* =================== TASKS =================== */
let fOwner = '', fStatus = '';

function taskDialog(t, ctx) {
  const isNew = !t;
  const days = raceDays();
  const x = t || { id: uid('t'), race: state.ui.race, text: '', day: days[0] ? days[0].id : '', heading: '', ownerId: '', notes: '', done: false };
  const text = h('textarea', { rows: 3, placeholder: 'Confirm garage tour access with the team', 'aria-label': 'Task' }, x.text || '');
  const day = h('select', {}, days.map(d => h('option', { value: d.id, selected: d.id === x.day }, d.label)));
  const headings = [...new Set(state.lists.tasks.filter(i => i.race === state.ui.race && i.heading).map(i => i.heading))];
  const heading = h('input', { value: x.heading || '', placeholder: 'Admin', list: 'headings-' + x.id });
  const dl = h('datalist', { id: 'headings-' + x.id }, headings.map(v => h('option', { value: v })));
  const owner = h('select', {}, h('option', { value: '' }, 'Unassigned'), raceTeam().map(u => h('option', { value: u.id, selected: u.id === x.ownerId }, u.name)));
  const notes = h('textarea', { rows: 3 }, x.notes || '');
  const dlg = h('dialog', { class: 'dlg dlg2 plain', 'aria-label': isNew ? 'New task' : 'Edit task' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg), dl,
    h('h2', { style: 'margin:0 0 16px' }, isNew ? 'New task' : 'Edit task'),
    h('div', { class: 'stack' },
      h('label', {}, 'Task', text),
      h('div', { class: 'two-col' }, h('label', {}, 'Due day', day), h('label', {}, 'Heading', heading)),
      h('label', {}, 'Owner', owner),
      h('label', {}, 'Notes', notes)),
    h('div', { class: 'plainfoot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this task?')) { state.lists.tasks = state.lists.tasks.filter(y => y !== t); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', {
        class: 'primary', type: 'button', style: 'padding:12px 26px', onclick: () => {
          if (!text.value.trim()) { alert('Write the task first.'); return; }
          Object.assign(x, { text: text.value.trim(), day: day.value, heading: heading.value.trim(), ownerId: owner.value, notes: notes.value.trim() });
          if (isNew) state.lists.tasks.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  openDialog(dlg);
  text.focus();
}

function saveTemplate(ctx) {
  const days = raceDays();
  const mine = state.lists.tasks.filter(t => t.race === state.ui.race);
  if (!mine.length) { alert('There are no tasks in this event to save.'); return; }
  const name = h('input', { required: true, placeholder: 'Pre-weekend admin', style: 'width:100%' });
  const dlg = h('dialog', { class: 'dlg', 'aria-label': 'Save as template' });
  dlg.append(h('div', {}, h('h2', {}, 'Save as template'),
    h('p', { class: 'mute' }, 'Saves the ' + mine.length + ' task(s) of this event: task, heading, notes and which day of the event they fall on. Owners and ticks are not saved. Templates can be used in any event.'),
    h('div', { class: 'row' }, h('label', { style: 'flex:1' }, 'Template name', name)),
    h('div', { class: 'row', style: 'margin:0' },
      h('button', {
        class: 'primary', onclick: () => {
          const n = name.value.trim();
          if (!n) { alert('Give the template a name.'); return; }
          state.templates.tasks.push({ id: uid('tp'), name: n, items: mine.map(t => ({ text: t.text, heading: t.heading || '', notes: t.notes || '', dayIndex: Math.max(0, days.findIndex(d => d.id === t.day)) })) });
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save template'),
      h('button', { onclick: () => dlg.close() }, 'Cancel'))));
  openDialog(dlg);
  name.focus();
}

function startFromTemplate(ctx) {
  const days = raceDays();
  const tps = state.templates.tasks;
  const dlg = h('dialog', { class: 'dlg', 'aria-label': 'Start from template' });
  if (!tps.length) {
    dlg.append(h('div', {}, h('h2', {}, 'Start from template'), h('p', { class: 'mute' }, 'No saved templates yet. Use "Save as template" in an event that has tasks.'), h('button', { onclick: () => dlg.close() }, 'Close')));
  } else {
    const sel = h('select', { 'aria-label': 'Template' }, tps.map(t => h('option', { value: t.id }, t.name + ' (' + t.items.length + ' tasks)')));
    dlg.append(h('div', {}, h('h2', {}, 'Start from template'),
      h('p', { class: 'mute' }, 'Copies the tasks into this event. Each task goes on the same day number of the event (the first day, the second day, and so on), or the last day if this event is shorter.'),
      h('div', { class: 'row' }, field('Template', sel)),
      h('div', { class: 'row', style: 'margin:0' },
        h('button', {
          class: 'primary', onclick: () => {
            const tp = tps.find(t => t.id === sel.value);
            tp.items.forEach(i => state.lists.tasks.push({ id: uid('t'), race: state.ui.race, text: i.text, heading: i.heading, notes: i.notes, day: days[Math.min(i.dayIndex, days.length - 1)].id, ownerId: '', done: false }));
            save(); dlg.close(); ctx.rerender();
          }
        }, 'Add the tasks'),
        h('button', { class: 'danger', onclick: () => { const tp = tps.find(t => t.id === sel.value); if (confirm('Delete the template "' + tp.name + '"?')) { state.templates.tasks = tps.filter(t => t !== tp); save(); dlg.close(); ctx.rerender(); } } }, 'Delete template'),
        h('button', { onclick: () => dlg.close() }, 'Cancel'))));
  }
  openDialog(dlg);
}

function tasks(ctx) {
  const mine = state.lists.tasks.filter(t => t.race === state.ui.race);
  const shown = mine.filter(t => (!fOwner || (fOwner === '__none' ? !t.ownerId : t.ownerId === fOwner)) && (!fStatus || (fStatus === 'done' ? t.done : !t.done)));
  const days = raceDays();
  const groups = days.map(d => ({ d, items: shown.filter(t => t.day === d.id) })).filter(g => g.items.length);
  const orphans = shown.filter(t => !days.some(d => d.id === t.day));
  if (orphans.length) groups.push({ d: { label: 'No due day', date: '' }, items: orphans });

  const row = t => h('div', { class: 'taskrow' },
    h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': 'Done: ' + t.text, onchange: e => { t.done = e.target.checked; save(); ctx.rerender(); } }),
    h('div', { class: 'grow' }, h('div', { class: t.done ? 'done' : '' }, t.text), t.notes ? h('div', { class: 'mute' }, t.notes) : null),
    h('span', { class: 'pill' }, staffName(t.ownerId) || 'Unassigned'),
    h('button', { 'aria-label': 'Edit task', onclick: () => taskDialog(t, ctx) }, 'Edit'));

  const body = groups.map(g => {
    const heads = [...new Set(g.items.map(t => t.heading || ''))];
    return h('section', { class: 'card', 'aria-label': g.d.label },
      h('div', { class: 'sectionhead' }, h('h2', {}, g.d.label), h('span', {}, g.d.date ? fmtDate(g.d.date) : '')),
      heads.map(hd => h('div', {}, hd ? h('div', { class: 'headline' }, hd) : null, g.items.filter(t => (t.heading || '') === hd).map(row))));
  });

  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('span', { class: 'mute', role: 'status' }, mine.length + ' task' + (mine.length === 1 ? '' : 's') + ' \u00b7 ' + mine.filter(t => t.done).length + ' done'),
      h('div', { class: 'row', style: 'margin:0' },
        h('button', { class: 'linkbtn', onclick: () => startFromTemplate(ctx) }, 'Start from template'),
        h('button', { class: 'linkbtn', onclick: () => saveTemplate(ctx) }, 'Save as template'),
        h('button', { class: 'primary', onclick: () => taskDialog(null, ctx) }, 'New task'))),
    h('div', { class: 'row noprint' },
      h('select', { 'aria-label': 'Owner filter', onchange: e => { fOwner = e.target.value; ctx.rerender(); } }, h('option', { value: '' }, 'All owners'), h('option', { value: '__none', selected: fOwner === '__none' }, 'Unassigned'), raceTeam().map(u => h('option', { value: u.id, selected: u.id === fOwner }, u.name))),
      h('select', { 'aria-label': 'Status filter', onchange: e => { fStatus = e.target.value; ctx.rerender(); } }, [['', 'All statuses'], ['open', 'Open'], ['done', 'Done']].map(([v, t]) => h('option', { value: v, selected: v === fStatus }, t)))),
    groups.length ? body : (mine.length ? h('div', { class: 'dashed' }, h('strong', {}, 'No tasks match the filters'), h('span', { class: 'mute' }, 'Change the owner or status filter to see more.'))
      : h('div', { class: 'dashed' }, h('strong', {}, 'Nothing on the list yet'), h('span', { class: 'mute' }, 'Add the first task, or copy a saved template into this event.'))));
}

/* =================== PACKING =================== */
const MODES = [['fixed', 'Fixed number'], ['guest', 'One per guest'], ['staff', 'One per staff member'], ['person', 'One per person (guests + staff)']];
const guestsTotal = () => raceGuests().reduce((n, g) => n + (g.pax || 1), 0);
const qtyOf = p => p.mode === 'guest' ? guestsTotal() : p.mode === 'staff' ? raceTeam().length : p.mode === 'person' ? guestsTotal() + raceTeam().length : (p.qty || 1);

function packDialog(p, ctx) {
  const isNew = !p;
  const x = p || { id: uid('p'), race: state.ui.race, text: '', mode: 'fixed', qty: 1, source: state.options.packingSources[0] || '', status: state.options.packingStatuses[0] || '', container: '', notes: '', done: false };
  const opt = (list, cur) => { const l = [...list]; if (cur && !l.includes(cur)) l.push(cur); return l.map(v => h('option', { value: v, selected: v === cur }, v)); };
  const text = h('input', { value: x.text || '', placeholder: 'Welcome gifts', 'aria-label': 'Item' });
  const mode = h('select', { 'aria-label': 'Quantity', onchange: () => sync() }, MODES.map(([v, t]) => h('option', { value: v, selected: v === x.mode }, t)));
  const qty = h('input', { type: 'number', min: 1, value: x.qty || 1, 'aria-label': 'Number needed' });
  const qtyNote = h('div', { class: 'mute', style: 'font-weight:400' });
  const source = h('select', {}, opt(state.options.packingSources, x.source));
  const status = h('select', {}, opt(state.options.packingStatuses, x.status));
  const container = h('input', { value: x.container || '', placeholder: 'Suitcase 1' });
  const notes = h('textarea', { rows: 3 }, x.notes || '');
  function sync() { const fixed = mode.value === 'fixed'; qty.disabled = !fixed; qtyNote.textContent = fixed ? '' : 'Worked out from the guests and staff of this event: ' + qtyOf({ mode: mode.value }); }
  const dlg = h('dialog', { class: 'dlg dlg2 plain', 'aria-label': isNew ? 'New packing item' : 'Edit packing item' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('h2', { style: 'margin:0 0 16px' }, isNew ? 'New packing item' : 'Edit packing item'),
    h('div', { class: 'stack' },
      h('label', {}, 'Item', text),
      h('label', {}, 'Quantity', mode),
      h('label', {}, 'Number needed', qty, qtyNote),
      h('div', { class: 'two-col' }, h('label', {}, 'Source', source), h('label', {}, 'Status', status)),
      h('label', {}, 'Container', container),
      h('label', {}, 'Notes', notes)),
    h('div', { class: 'plainfoot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this item?')) { state.lists.packing = state.lists.packing.filter(y => y !== p); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', {
        class: 'primary', type: 'button', style: 'padding:12px 26px', onclick: () => {
          if (!text.value.trim()) { alert('Give the item a name.'); return; }
          Object.assign(x, { text: text.value.trim(), mode: mode.value, qty: Math.max(1, +qty.value || 1), source: source.value, status: status.value, container: container.value.trim(), notes: notes.value.trim(), done: status.value === 'Packed' });
          if (isNew) state.lists.packing.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  sync();
  openDialog(dlg);
  text.focus();
}

function packing(ctx) {
  const mine = state.lists.packing.filter(p => p.race === state.ui.race);
  const packed = mine.filter(p => p.status === 'Packed');
  const notPacked = mine.filter(p => p.status !== 'Packed');
  const gt = guestsTotal();

  const sizes = ['S', 'M', 'L', 'XL'];
  const team = raceTeam();
  const counts = sizes.map(s => team.filter(t => t.size === s).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const noSize = team.length - total;
  const SH = state.options.kit.shirts, PO = state.options.kit.polos;
  const accent = 'color:var(--accent);font-weight:700';

  const left = h('div', { class: 'card' }, mine.length ? table(['Item', 'Qty', 'Source', 'Container', 'Status', ''], mine.map(p => [
    h('div', {}, h('strong', {}, p.text), p.notes ? h('div', { class: 'mute' }, p.notes) : null),
    h('div', {}, qtyOf(p), p.mode !== 'fixed' ? h('div', { class: 'mute' }, MODES.find(m => m[0] === p.mode)[1].toLowerCase()) : null),
    p.source || '', p.container || '',
    h('select', { 'aria-label': 'Status of ' + p.text, onchange: e => { p.status = e.target.value; p.done = p.status === 'Packed'; save(); ctx.rerender(); } }, [...state.options.packingStatuses, ...(state.options.packingStatuses.includes(p.status) ? [] : [p.status])].map(v => h('option', { value: v, selected: v === p.status }, v))),
    h('button', { onclick: () => packDialog(p, ctx) }, 'Edit')])) : h('p', { class: 'mute' }, 'Nothing on the packing list yet.'));

  const notYet = h('div', { class: 'card' },
    h('div', { class: 'sectionhead', style: 'margin-top:0' }, h('span', { style: accent }, 'Not packed yet'), h('span', {}, gt + ' guest' + (gt === 1 ? '' : 's') + ' across the weekend')),
    notPacked.length ? notPacked.map(p => h('div', { class: 'item' }, h('b', { style: 'min-width:40px' }, '\u00d7' + qtyOf(p)), h('span', {}, p.text + (p.container ? ' \u00b7 ' + p.container : '')))) : h('p', { class: 'mute' }, 'Everything on the list is packed.'));

  const kit = h('div', { class: 'card' },
    h('div', { class: 'sectionhead', style: 'margin-top:0' }, h('span', { style: accent }, 'Staff kit by size'), h('span', {}, SH + ' shirts and ' + PO + ' polos per person')),
    h('table', { class: 'rtable' }, h('thead', {}, h('tr', {}, ['Size', 'People', 'Shirts', 'Polos'].map(x => h('th', {}, x)))),
      h('tbody', {}, sizes.map((s, i) => h('tr', {}, h('td', {}, h('strong', {}, s)), h('td', {}, counts[i]), h('td', {}, counts[i] * SH), h('td', {}, counts[i] * PO))),
        h('tr', {}, h('td', { style: accent }, 'Total'), h('td', { style: accent }, total), h('td', { style: accent }, total * SH), h('td', { style: accent }, total * PO)))),
    h('p', { class: 'mute', style: 'margin:10px 0 0' }, 'Sizes come from each person\u2019s record (Settings \u2192 Team).' + (noSize ? ' ' + noSize + ' without a size yet.' : '')));

  return h('div', {},
    h('div', { class: 'toolbar noprint' }, h('span', { class: 'mute', role: 'status' }, mine.length + ' item' + (mine.length === 1 ? '' : 's') + ' \u00b7 ' + packed.length + ' packed'),
      h('button', { class: 'primary', onclick: () => packDialog(null, ctx) }, 'New item')),
    h('div', { class: 'packgrid' }, left, h('div', {}, notYet, kit)));
}

export const checklistPages = [
  { path: 'tasks', label: 'Tasks', render: tasks },
  { path: 'packing', label: 'Packing', render: packing },
  { path: 'accreditation', label: 'Accreditation', render: accreditation },
  { path: 'deliveries', label: 'Deliveries', render: deliveries }
];
