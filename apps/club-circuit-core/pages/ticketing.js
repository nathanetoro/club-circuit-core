import { state, save, uid, raceGuests, raceTeam } from '../store.js';
import { h } from '../ui.js';
import { closeX, openDialog } from '../ui.js';
import { todayStr } from '../clock.js';

const fmt = iso => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const opt = (list, cur) => { const l = [...list]; if (cur && !l.includes(cur)) l.push(cur); return l.map(v => h('option', { value: v, selected: v === cur }, v)); };

// Table that keeps its column headings when empty.
function tbl(heads, rows, emptyText, rightFrom) {
  const th = (t, i) => h('th', { style: rightFrom != null && i >= rightFrom ? 'text-align:right' : '' }, t);
  return h('div', {}, h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(th))),
    h('tbody', {}, rows.map(r => h('tr', {}, r.map((c, i) => h('td', { style: rightFrom != null && i >= rightFrom ? 'text-align:right' : '' }, c)))))),
  rows.length ? null : h('p', { class: 'mute', style: 'margin:14px 8px' }, emptyText)));
}

/* =================== ACCREDITATION =================== */
const MODES = [['hand', 'Entered by hand'], ['guest', 'One per guest'], ['staff', 'One per staff member'], ['person', 'One per person (guests + staff)']];
const guestsTotal = () => raceGuests().reduce((n, g) => n + (g.pax || 1), 0);
const neededOf = r => r.mode === 'guest' ? guestsTotal() : r.mode === 'staff' ? raceTeam().length : r.mode === 'person' ? guestsTotal() + raceTeam().length : (r.needed || 0);

function accDialog(a, ctx) {
  const isNew = !a;
  const x = a || { id: uid('a'), race: state.ui.race, ticketType: state.options.ticketTypes[0] || '', label: '', mode: 'hand', needed: 0, received: 0, notes: '' };
  const type = h('select', { 'aria-label': 'Ticket type' }, opt(state.options.ticketTypes, x.ticketType));
  const label = h('input', { value: x.label || '', placeholder: 'Paddock Club tickets' });
  const mode = h('select', { 'aria-label': 'Quantity needed', onchange: () => sync() }, MODES.map(([v, t]) => h('option', { value: v, selected: v === x.mode }, t)));
  const needed = h('input', { type: 'number', min: 0, value: x.needed || 0, 'aria-label': 'Number needed' });
  const note = h('div', { class: 'mute', style: 'font-weight:400' });
  const received = h('input', { type: 'number', min: 0, value: x.received || 0, 'aria-label': 'Number received' });
  const notes = h('textarea', { rows: 3, placeholder: 'Held by the accreditation desk' }, x.notes || '');
  function sync() { const hand = mode.value === 'hand'; needed.disabled = !hand; note.textContent = hand ? '' : 'Worked out from the guests and staff of this event: ' + neededOf({ mode: mode.value }); }
  const dlg = h('dialog', { class: 'dlg dlg2 plain', 'aria-label': isNew ? 'New accreditation row' : 'Edit accreditation row' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('h2', { style: 'margin:0 0 16px' }, isNew ? 'New accreditation row' : 'Edit accreditation row'),
    h('div', { class: 'stack' },
      h('label', {}, 'Ticket type', type), h('label', {}, 'Label', label), h('label', {}, 'Quantity needed', mode),
      h('label', {}, 'Number needed', needed, note), h('label', {}, 'Number received', received), h('label', {}, 'Holder or notes', notes)),
    h('div', { class: 'plainfoot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this row?')) { state.lists.accreditation = state.lists.accreditation.filter(y => y !== a); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', {
        class: 'primary', type: 'button', style: 'padding:12px 26px', onclick: () => {
          Object.assign(x, { ticketType: type.value, label: label.value.trim(), mode: mode.value, needed: Math.max(0, +needed.value || 0), received: Math.max(0, +received.value || 0), notes: notes.value.trim() });
          if (isNew) state.lists.accreditation.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  sync();
  openDialog(dlg);
}

export function accreditation(ctx) {
  const rows = state.lists.accreditation.filter(r => r.race === state.ui.race);
  const short = rows.filter(r => (r.received || 0) < neededOf(r)).length;
  const status = r => {
    const d = (r.received || 0) - neededOf(r);
    return d < 0 ? h('span', { class: 'pill red' }, 'Short by ' + -d) : d > 0 ? h('span', { class: 'pill' }, 'Over by ' + d) : h('span', { class: 'pill green' }, 'Covered');
  };
  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('span', { class: 'mute', role: 'status' }, rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' \u00b7 ' + (short ? short + ' short' : 'all covered')),
      h('button', { class: 'primary', onclick: () => accDialog(null, ctx) }, 'New row')),
    h('div', { class: 'card' }, tbl(['Ticket type', 'Needed', 'Received', 'Status', ''], rows.map(r => [
      h('div', {}, h('strong', {}, r.label || r.ticketType), r.label ? h('div', { class: 'mute' }, r.ticketType) : null, r.notes ? h('div', { class: 'mute' }, r.notes) : null),
      neededOf(r),
      h('input', { type: 'number', min: 0, value: r.received || 0, style: 'width:80px', 'aria-label': 'Received: ' + (r.label || r.ticketType), onchange: e => { r.received = Math.max(0, +e.target.value || 0); save(); ctx.rerender(); } }),
      status(r), h('button', { onclick: () => accDialog(r, ctx) }, 'Edit')]), 'No accreditation rows yet.', 1)));
}

/* =================== DELIVERIES =================== */
function delDialog(d, ctx) {
  const isNew = !d;
  const x = d || { id: uid('d'), race: state.ui.race, text: '', qty: 1, status: state.options.deliveryStatus[0] || '', supplier: '', expected: '', neededBy: '', notes: '' };
  const item = h('input', { value: x.text || '', placeholder: 'Branded gift boxes', 'aria-label': 'Item' });
  const qty = h('input', { type: 'number', min: 1, value: x.qty || 1, 'aria-label': 'Quantity' });
  const status = h('select', {}, opt(state.options.deliveryStatus, x.status));
  const supplier = h('input', { value: x.supplier || '' });
  const expected = h('input', { type: 'date', value: x.expected || '' });
  const needed = h('input', { type: 'date', value: x.neededBy || '' });
  const notes = h('textarea', { rows: 3 }, x.notes || '');
  const dlg = h('dialog', { class: 'dlg dlg2 plain', 'aria-label': isNew ? 'New delivery' : 'Edit delivery' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('h2', { style: 'margin:0 0 16px' }, isNew ? 'New delivery' : 'Edit delivery'),
    h('div', { class: 'stack' },
      h('label', {}, 'Item', item),
      h('div', { class: 'two-col' }, h('label', {}, 'Quantity', qty), h('label', {}, 'Status', status)),
      h('label', {}, 'Supplier', supplier),
      h('div', { class: 'two-col' }, h('label', {}, 'Expected', expected), h('label', {}, 'Needed by', needed)),
      h('label', {}, 'Notes', notes)),
    h('div', { class: 'plainfoot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this delivery?')) { state.lists.deliveries = state.lists.deliveries.filter(y => y !== d); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', {
        class: 'primary', type: 'button', style: 'padding:12px 26px', onclick: () => {
          if (!item.value.trim()) { alert('Give the item a name.'); return; }
          Object.assign(x, { text: item.value.trim(), qty: Math.max(1, +qty.value || 1), status: status.value, supplier: supplier.value.trim(), expected: expected.value, neededBy: needed.value, notes: notes.value.trim() });
          if (isNew) state.lists.deliveries.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  openDialog(dlg);
  item.focus();
}

export function deliveries(ctx) {
  const rows = state.lists.deliveries.filter(r => r.race === state.ui.race).sort((a, b) => (a.neededBy || '9999').localeCompare(b.neededBy || '9999'));
  const today = todayStr();
  const flag = r => {
    if (r.status === 'Received') return null;
    if (r.neededBy && r.neededBy < today) return h('span', { class: 'pill red', style: 'margin-left:6px' }, 'Overdue');
    if (r.expected && r.neededBy && r.expected > r.neededBy) return h('span', { class: 'pill red', style: 'margin-left:6px' }, 'Arrives late');
    return null;
  };
  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('span', { class: 'mute', role: 'status' }, rows.length + ' deliver' + (rows.length === 1 ? 'y' : 'ies') + ' tracked'),
      h('button', { class: 'primary', onclick: () => delDialog(null, ctx) }, 'New delivery')),
    h('div', { class: 'card' }, tbl(['Item', 'Qty', 'Supplier', 'Expected', 'Needed by', 'Status', ''], rows.map(r => [
      h('div', {}, h('strong', {}, r.text), r.notes ? h('div', { class: 'mute' }, r.notes) : null),
      r.qty || 1, r.supplier || '', fmt(r.expected), h('span', {}, fmt(r.neededBy), flag(r)),
      h('select', { 'aria-label': 'Status of ' + r.text, onchange: e => { r.status = e.target.value; save(); ctx.rerender(); } }, opt(state.options.deliveryStatus, r.status)),
      h('button', { onclick: () => delDialog(r, ctx) }, 'Edit')]), 'No deliveries tracked yet.')));
}
