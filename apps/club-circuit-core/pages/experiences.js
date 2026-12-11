import { state, save, uid, seatsUsed, guestById, raceExps, raceDays, raceTeam, attending, slotTitle } from '../store.js';
import { h, field, table, bar, toMin } from '../ui.js';

const leadName = x => { const t = state.team.find(u => u.id === x.leadId); return t ? t.name : ''; };
const dayLabel = id => (state.days.find(d => d.id === id) || {}).label || '';
const overlaps = (a, b) => a.day === b.day && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);
const tagPills = g => (g.tags || []).map(t => h('span', { class: 'pill' + (/allerg/i.test(t) ? ' red' : ''), style: 'margin-right:4px' }, t));

// Capacity is a hard limit. Returns '' when booked, a message otherwise.
function addBooking(x, g, seats) {
  const left = x.capacity - seatsUsed(x);
  if (seats > left) return 'Capacity is a hard limit: only ' + left + ' seat(s) left in "' + slotTitle(x) + '".';
  const clash = raceExps().find(o => o !== x && overlaps(o, x) && o.bookings.some(b => b.guestId === g.id));
  if (clash && !confirm(g.name + ' is already booked in "' + slotTitle(clash) + '" at the same time. Book anyway?')) return 'cancelled';
  x.bookings.push({ guestId: g.id, seats, status: state.options.bookingStatuses[0] || 'Booked' });
  return '';
}

/* ---------- Add / edit experience ---------- */
function slotDialog(x, ctx) {
  const isNew = !x;
  const opts = state.options.expTypes.map(t => ({ ...t }));
  const s = x || { id: uid('x'), race: state.ui.race, title: '', type: opts[0] ? opts[0].name : '', day: state.ui.day, start: '', end: '', capacity: opts[0] ? opts[0].capacity : 10, leadId: '', meetingPoint: '', notes: '', bookings: [] };
  if (s.type && !opts.some(t => t.name === s.type)) opts.push({ name: s.type, capacity: s.capacity });
  const defaultFor = name => { const t = opts.find(o => o.name === name); return t ? t.capacity : null; };

  const hint = h('div', { class: 'hint' });
  const cap = h('input', { type: 'number', min: 1, value: s.capacity });
  const updateHint = () => { const d = defaultFor(type.value); hint.textContent = d == null ? '' : 'List default: ' + d; };
  const type = h('select', { 'aria-label': 'Type', onchange: () => { const d = defaultFor(type.value); if (d != null) cap.value = d; updateHint(); } },
    opts.length ? opts.map(t => h('option', { value: t.name, selected: t.name === s.type }, t.name + ' \u00b7 ' + t.capacity + ' people')) : h('option', { value: '' }, 'No types yet (add them in Settings)'));
  const day = h('select', {}, raceDays().map(d => h('option', { value: d.id, selected: d.id === s.day }, d.label)));
  const start = h('input', { type: 'time', value: s.start });
  const end = h('input', { type: 'time', value: s.end });
  const meet = h('input', { value: s.meetingPoint || '', placeholder: 'Paddock Club reception' });
  const lead = h('select', {}, h('option', { value: '' }, 'No lead yet'), raceTeam().map(t => h('option', { value: t.id, selected: t.id === s.leadId }, t.name)));
  const notes = h('textarea', { rows: 3 }, s.notes || '');
  updateHint();

  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'Add an experience' : 'Edit experience' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() },
    h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7'),
    h('div', { class: 'eyebrow' }, isNew ? 'New experience' : 'Edit experience'),
    h('h2', { style: 'font-size:28px;margin:6px 0 18px' }, isNew ? 'Add an experience' : 'Edit experience'),
    h('div', { class: 'stack' },
      h('label', {}, 'Type', type),
      h('div', { class: 'two-col' }, h('label', {}, 'Day', day), h('label', {}, 'Capacity', cap, hint)),
      h('div', { class: 'two-col' }, h('label', {}, 'Start', start), h('label', {}, 'End', end)),
      h('label', {}, 'Meeting point', meet),
      h('label', {}, 'Lead', lead),
      h('label', {}, 'Notes', notes)),
    h('div', { class: 'dlg-foot' },
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!type.value) { alert('Choose a type. Add types in Settings \u2192 Experience types.'); return; }
          if (!start.value || !end.value) { alert('Start and end times are required.'); return; }
          if (toMin(end.value) <= toMin(start.value)) { alert('End time must be after start time.'); return; }
          const c = +cap.value || 0;
          if (c < 1) { alert('Capacity must be at least 1.'); return; }
          if (c < seatsUsed(s)) { alert('Capacity cannot be below the ' + seatsUsed(s) + ' seats already booked.'); return; }
          Object.assign(s, { title: type.value, type: type.value, day: day.value, start: start.value, end: end.value, capacity: c, leadId: lead.value, meetingPoint: meet.value.trim(), notes: notes.value.trim() });
          if (isNew) state.experiences.push(s);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- Overview ---------- */
function overview(ctx) {
  const all = raceExps();
  const sections = raceDays().map(d => {
    const slots = all.filter(e => e.day === d.id).sort((a, b) => a.start.localeCompare(b.start));
    if (!slots.length) return null;
    return h('section', { 'aria-label': d.label },
      h('div', { class: 'sectionhead' }, h('h2', {}, d.label), h('span', {}, d.date)),
      h('div', { class: 'grid' }, slots.map(e => {
        const used = seatsUsed(e);
        const names = e.bookings.map(b => (guestById(b.guestId) || {}).name).filter(Boolean);
        return h('div', { class: 'card' },
          h('h3', { style: 'margin:0 0 4px' }, h('a', { href: '#/experiences/slot/' + e.id }, slotTitle(e))),
          e.meetingPoint ? h('div', { class: 'mute' }, 'Meeting point: ' + e.meetingPoint) : null,
          h('div', { class: 'mute' }, 'Lead: ' + (leadName(e) || 'not assigned')),
          h('p', { style: 'margin:10px 0 6px' }, used + ' / ' + e.capacity + ' seats' + (used >= e.capacity ? ' \u00b7 full' : '')),
          bar(used, e.capacity),
          h('p', { class: 'mute', style: 'margin:8px 0 0' }, names.length ? names.slice(0, 4).join(', ') + (names.length > 4 ? ' +' + (names.length - 4) + ' more' : '') : 'No guests booked yet.'));
      })));
  }).filter(Boolean);

  return h('div', {},
    h('div', { class: 'toolbar noprint' },
      h('span', { class: 'mute', role: 'status' }, all.length + ' slot' + (all.length === 1 ? '' : 's') + ' across the weekend'),
      h('div', { class: 'row', style: 'margin:0' },
        h('button', { class: 'primary', onclick: () => slotDialog(null, ctx) }, '+ Add experience'))),
    sections.length ? sections : h('div', { class: 'card empty' }, 'No experiences yet. Add the first slot and its guests can be booked in.'));
}

/* ---------- Slot detail ---------- */
function detail(ctx) {
  const x = state.experiences.find(e => e.id === ctx.rest[0]);
  if (!x) return h('div', { class: 'card' }, 'Slot not found. ', h('a', { href: '#/experiences' }, 'Back'));
  const booked = new Set(x.bookings.map(b => b.guestId));
  const avail = attending(x.day).filter(g => !booked.has(g.id));
  const guest = h('select', { 'aria-label': 'Guest' }, avail.map(g => h('option', { value: g.id }, g.name + ' (' + g.pax + ' pax)')));
  const seats = h('input', { type: 'number', min: 1, value: 1, style: 'width:70px', 'aria-label': 'Seats' });
  guest.addEventListener('change', () => { const g = guestById(guest.value); if (g) seats.value = g.pax || 1; });
  if (avail[0]) seats.value = avail[0].pax || 1;
  const used = seatsUsed(x);

  return h('div', {},
    h('p', {}, h('a', { href: '#/experiences' }, '\u2190 All experiences')),
    h('div', { class: 'card' },
      h('h2', {}, slotTitle(x)),
      h('div', { class: 'mute' }, 'Lead: ' + (leadName(x) || 'not assigned')),
      x.meetingPoint ? h('div', { class: 'mute' }, 'Meeting point: ' + x.meetingPoint) : null,
      x.notes ? h('p', {}, x.notes) : null,
      h('p', {}, used + ' / ' + x.capacity + ' seats'), bar(used, x.capacity),
      h('div', { class: 'row', style: 'margin-top:12px' },
        h('button', { onclick: () => slotDialog(x, ctx) }, 'Edit slot'),
        h('button', { class: 'danger', onclick: () => { if (confirm('Delete this slot and its bookings?')) { state.experiences = state.experiences.filter(e => e !== x); save(); location.hash = '#/experiences'; } } }, 'Delete slot'))),
    h('div', { class: 'card' }, h('h2', {}, 'Guests booked'),
      table(['Guest', 'Organisation', 'Type', 'Dietary', 'Seats', 'Status', ''], x.bookings.map(b => {
        const g = guestById(b.guestId);
        return [g ? g.name : '(deleted)', g ? g.company || '' : '', g ? g.category || '' : '', g ? tagPills(g) : '',
          h('input', {
            type: 'number', min: 1, value: b.seats, style: 'width:70px', 'aria-label': 'Seats', onchange: e => {
              const n = +e.target.value || 1;
              if (used - b.seats + n > x.capacity) { alert('Capacity is a hard limit: ' + x.capacity + ' seats.'); ctx.rerender(); return; }
              b.seats = n; save(); ctx.rerender();
            }
          }),
          h('select', { 'aria-label': 'Booking status', onchange: e => { b.status = e.target.value; save(); ctx.rerender(); } }, [...state.options.bookingStatuses, ...(!b.status || state.options.bookingStatuses.includes(b.status) ? [] : [b.status])].map(v => h('option', { value: v, selected: v === (b.status || state.options.bookingStatuses[0]) }, v))),
          h('button', { class: 'danger', onclick: () => { x.bookings = x.bookings.filter(y => y !== b); save(); ctx.rerender(); } }, 'Remove')];
      })),
      avail.length ? h('form', {
        class: 'row', style: 'margin-top:12px', onsubmit: e => {
          e.preventDefault();
          const g = guestById(guest.value);
          const msg = addBooking(x, g, +seats.value || 1);
          if (msg && msg !== 'cancelled') alert(msg);
          if (!msg) save();
          ctx.rerender();
        }
      }, field('Add guest (attending ' + dayLabel(x.day) + ')', guest), field('Seats', seats), h('button', { class: 'primary', type: 'submit' }, 'Book')) :
        h('p', { class: 'mute' }, 'Every guest attending ' + dayLabel(x.day) + ' is already booked in.')));
}

export const experiencePages = [
  { path: '', label: 'Experiences', render: overview },
  { path: 'slot', label: 'Slot detail', render: detail, hidden: true }
];
