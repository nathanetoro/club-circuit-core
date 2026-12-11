import { state, save, uid, guestById, raceGuests, raceDays, raceTeam, syncRun, syncGuestFlights } from '../store.js';
import { h, field, table, toMin } from '../ui.js';
import { downloadXlsx } from '../xlsx.js';

const T = () => state.transport;
const raceVehicles = () => T().vehicles.filter(v => v.race === state.ui.race);
const raceRuns = () => T().runs.filter(r => r.race === state.ui.race);
const raceFlights = () => T().flights.filter(f => f.race === state.ui.race);
const curDay = () => { const ds = raceDays(); return ds.find(d => d.id === state.ui.day) || ds[0]; };
const dayLabel = id => (state.days.find(d => d.id === id) || {}).label || '';
const norm = s => (s || '').toUpperCase().replace(/\s+/g, '');

// A run without an end time is a point in time: it only clashes when another run covers that moment.
const endOf = r => (r.end ? toMin(r.end) : toMin(r.start));
function overlap(a, b) {
  if (a.day !== b.day) return false;
  const sa = toMin(a.start), ea = endOf(a), sb = toMin(b.start), eb = endOf(b);
  return sa === sb || (sa < eb && sb < ea) || (ea === sa && sb <= sa && sa < eb) || (eb === sb && sa <= sb && sb < ea);
}

const pName = p => p.kind === 'guest' ? ((guestById(p.id) || {}).name || '(deleted)') : p.kind === 'staff' ? ((state.team.find(t => t.id === p.id) || {}).name || '(removed)') : p.label;
const pSeats = p => p.kind === 'guest' ? ((guestById(p.id) || {}).pax || 1) : p.kind === 'staff' ? 1 : (p.seats || 1);
const seatsOf = r => (r.passengers || []).reduce((n, p) => n + pSeats(p), 0);
const vehicleOf = r => T().vehicles.find(v => v.id === r.vehicleId);
const when = r => [r.standby && 'Standby ' + r.standby, r.pickupTime && 'Pickup ' + r.pickupTime, r.end ? 'Ends ' + r.end : 'Open end'].filter(Boolean).join(' \u00b7 ');
const personOf = f => f.personKind === 'guest' ? guestById(f.personId) : state.team.find(t => t.id === f.personId);

// Driver in charge: one per event, the escalation point for all drivers.
const dic = () => (state.races.find(x => x.id === state.ui.race) || {}).driverInCharge || { name: '', phone: '' };
const dicText = () => (dic().name ? dic().name + (dic().phone ? ' \u00b7 ' + dic().phone : '') : 'not set');

function problems(r) {
  const out = [];
  const v = vehicleOf(r);
  if (!v) return ['No vehicle'];
  if (raceRuns().some(o => o !== r && o.vehicleId === r.vehicleId && overlap(o, r))) out.push('Vehicle double-booked');
  if (seatsOf(r) > v.seats) out.push('Over capacity (' + seatsOf(r) + '/' + v.seats + ')');
  return out;
}

function dayPills(ctx, cls) {
  return h('div', { class: 'daypills ol noprint ' + (cls || ''), role: 'group', 'aria-label': 'Day' },
    raceDays().map(d => h('button', { 'aria-pressed': d.id === state.ui.day ? 'true' : 'false', onclick: () => { state.ui.day = d.id; save(); ctx.rerender(); } }, d.label)));
}
const bar = (left, right) => h('div', { class: 'toolbar noprint' }, left, h('div', { class: 'row', style: 'margin:0' }, right));
const closeBtn = dlg => h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7');

/* ---------- Add / edit run ---------- */
function runDialog(r, ctx) {
  const isNew = !r;
  const x = r || { id: uid('r'), race: state.ui.race, day: state.ui.day, vehicleId: '', flight: '', standby: '', pickupTime: '', endTime: '', pickupLoc: '', dropLoc: '', notes: '', critical: false, passengers: [] };
  let pax = JSON.parse(JSON.stringify(x.passengers || []));

  const vehicle = h('select', { 'aria-label': 'Vehicle', onchange: () => drawPax() }, h('option', { value: '' }, 'No vehicle yet'),
    raceVehicles().map(v => h('option', { value: v.id, selected: v.id === x.vehicleId }, v.name + ' (' + v.seats + ' seats)')));
  const day = h('select', { 'aria-label': 'Day' }, raceDays().map(d => h('option', { value: d.id, selected: d.id === x.day }, d.label)));
  const flight = h('input', { value: x.flight || '', placeholder: 'AZ 123', onchange: () => flightChanged() });
  const standby = h('input', { type: 'time', value: x.standby || '' });
  const pickup = h('input', { type: 'time', value: x.pickupTime || '' });
  const end = h('input', { type: 'time', value: x.endTime || '' });
  const locs = ((state.info[state.ui.race] || {}).locations || []).map(l => l.name);
  const listId = 'locs-' + x.id;
  const dl = h('datalist', { id: listId }, locs.map(n => h('option', { value: n })));
  const pLoc = h('input', { value: x.pickupLoc || '', placeholder: 'Choose a location or type one', list: listId });
  const dLoc = h('input', { value: x.dropLoc || '', placeholder: 'Choose a location or type one', list: listId });
  const notes = h('input', { value: x.notes || '', placeholder: 'Meet at arrivals door 4' });
  const crit = h('input', { type: 'checkbox', checked: !!x.critical });
  const paxHead = h('span', { class: 'mute' });
  const paxList = h('div', {});
  const search = h('input', { type: 'search', placeholder: 'Search guests and staff', 'aria-label': 'Search guests and staff', oninput: () => drawResults() });
  const results = h('div', { class: 'results' });
  const gLabel = h('input', { placeholder: 'Guests + agency host', 'aria-label': 'Group name' });
  const gSeats = h('input', { type: 'number', min: 1, value: 2, style: 'width:80px', 'aria-label': 'Group seats' });

  function drawPax() {
    const v = T().vehicles.find(z => z.id === vehicle.value);
    const used = pax.reduce((n, p) => n + pSeats(p), 0);
    paxHead.textContent = used + ' of ' + (v ? v.seats : '\u2014') + ' seats';
    paxHead.style.color = v && used > v.seats ? 'var(--bad)' : '';
    paxList.replaceChildren(...(pax.length ? pax.map((p, i) => h('div', { class: 'item', style: 'justify-content:space-between;align-items:center' },
      h('span', {}, pName(p) + (p.kind === 'group' ? ' \u00b7 group of ' + p.seats : p.kind === 'staff' ? ' \u00b7 staff' : pSeats(p) > 1 ? ' \u00b7 ' + pSeats(p) + ' seats' : '')),
      h('button', { type: 'button', class: 'danger linkbtn', 'aria-label': 'Remove ' + pName(p), onclick: () => { pax.splice(i, 1); drawPax(); } }, 'Remove')))
      : [h('p', { class: 'mute' }, 'Nobody in this run yet.')]));
  }

  function drawResults() {
    const q = search.value.trim().toLowerCase();
    if (!q) { results.replaceChildren(); return; }
    const have = new Set(pax.filter(p => p.kind !== 'group').map(p => p.kind + p.id));
    const gs = raceGuests().filter(g => !have.has('guest' + g.id) && (g.name + ' ' + (g.company || '')).toLowerCase().includes(q)).slice(0, 6)
      .map(g => ({ kind: 'guest', id: g.id, label: g.name + (g.company ? ' \u00b7 ' + g.company : '') + ' (guest)' }));
    const st = raceTeam().filter(t => !have.has('staff' + t.id) && t.name.toLowerCase().includes(q)).slice(0, 4).map(t => ({ kind: 'staff', id: t.id, label: t.name + ' (staff)' }));
    const all = [...gs, ...st];
    results.replaceChildren(...(all.length ? all.map(o => h('button', { type: 'button', class: 'resbtn', onclick: () => { pax.push({ kind: o.kind, id: o.id }); search.value = ''; results.replaceChildren(); drawPax(); } }, o.label)) : [h('p', { class: 'mute', style: 'padding:8px' }, 'No match.')]));
  }

  // Flight number matches recorded flights: offer to add those people and fill the times and places.
  function flightChanged() {
    const n = norm(flight.value);
    if (!n) return;
    const fs = raceFlights().filter(f => norm(f.flightNumber) === n);
    if (!fs.length) return;
    const have = new Set(pax.filter(p => p.kind !== 'group').map(p => p.kind + p.id));
    const add = fs.filter(f => !have.has(f.personKind + f.personId) && personOf(f));
    if (add.length && confirm('Add the ' + add.length + ' person(s) on flight ' + flight.value.trim() + ' to this run?\n' + add.map(f => personOf(f).name).join(', '))) {
      add.forEach(f => pax.push({ kind: f.personKind, id: f.personId }));
      const f0 = fs[0];
      if (!pickup.value && f0.time) pickup.value = f0.time;
      if (f0.direction === 'arrival' && !pLoc.value) pLoc.value = f0.airport || 'Airport';
      if (f0.direction === 'departure' && !dLoc.value) dLoc.value = f0.airport || 'Airport';
      const d = raceDays().find(y => y.date === f0.date);
      if (isNew && d) day.value = d.id;
    }
    drawPax();
  }

  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'Add a run' : 'Edit run' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeBtn(dlg), dl,
    h('div', { class: 'eyebrow' }, isNew ? 'New run' : 'Edit run'),
    h('h2', { style: 'font-size:28px;margin:6px 0 18px' }, isNew ? 'Add a run' : 'Edit run'),
    h('div', { class: 'stack' },
      h('label', {}, 'Vehicle', vehicle),
      h('div', { class: 'two-col' }, h('label', {}, 'Day', day), h('label', {}, 'Flight number', flight)),
      h('div', { class: 'two-col' }, h('label', {}, 'Standby', standby), h('label', {}, 'Pickup', pickup)),
      h('div', { class: 'two-col' }, h('label', {}, 'End (optional)', end, h('span', { class: 'hint' }, 'Leave empty to keep the run open.'))),
      h('label', {}, 'Pickup location', pLoc),
      h('label', {}, 'Drop-off location', dLoc),
      h('label', {}, 'Notes for the driver', notes),
      h('label', { style: 'flex-direction:row;align-items:center;text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink)' }, crit, 'Critical constraint'),
      h('div', {}, h('div', { class: 'row', style: 'justify-content:space-between;margin:0 0 8px' }, h('span', { class: 'sectionlabel', style: 'margin:0' }, 'Passengers'), paxHead), paxList,
        h('div', { style: 'margin-top:10px' }, search, results)),
      h('div', {}, h('div', { class: 'sectionlabel', style: 'margin:0 0 8px' }, 'Group without names'),
        h('div', { class: 'row', style: 'margin:0;flex-wrap:nowrap;align-items:center' }, gLabel, gSeats,
          h('button', { type: 'button', class: 'linkbtn', onclick: () => { const l = gLabel.value.trim(); if (!l) { alert('Give the group a name, for example "Guests + agency host".'); return; } pax.push({ kind: 'group', label: l, seats: Math.max(1, +gSeats.value || 1) }); gLabel.value = ''; gSeats.value = 2; drawPax(); } }, 'Add')))),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this run?')) { T().runs = T().runs.filter(y => y !== r); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!standby.value && !pickup.value) { alert('Enter a standby time or a pickup time.'); return; }
          const start = standby.value && pickup.value ? (standby.value < pickup.value ? standby.value : pickup.value) : (standby.value || pickup.value);
          if (end.value && end.value <= start) { alert('The end time must be after the start.'); return; }
          Object.assign(x, { day: day.value, vehicleId: vehicle.value, flight: flight.value.trim(), standby: standby.value, pickupTime: pickup.value, endTime: end.value, pickupLoc: pLoc.value.trim(), dropLoc: dLoc.value.trim(), notes: notes.value.trim(), critical: crit.checked, passengers: pax });
          syncRun(x);
          if (isNew) T().runs.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  drawPax();
  dlg.showModal();
}

/* ---------- Copy runs ---------- */
function copyRuns(ctx) {
  const day = curDay();
  const sources = raceDays().filter(d => d.id !== day.id && raceRuns().some(r => r.day === d.id));
  if (!sources.length) { alert('No other day has runs to copy.'); return; }
  const src = h('select', { 'aria-label': 'Copy from' }, sources.map(d => h('option', { value: d.id }, d.label)));
  const dlg = h('dialog', { class: 'dlg', 'aria-label': 'Copy runs' });
  dlg.append(h('div', {}, h('h2', {}, 'Copy runs to ' + day.label),
    h('p', { class: 'mute' }, 'Copies vehicle, times, locations and notes. Passengers and flight numbers are not copied, because they change from day to day.'),
    h('div', { class: 'row' }, field('Copy from', src)),
    h('div', { class: 'row', style: 'margin:0' },
      h('button', {
        class: 'primary', onclick: () => {
          raceRuns().filter(r => r.day === src.value).forEach(r => { const n = { ...JSON.parse(JSON.stringify(r)), id: uid('r'), day: day.id, passengers: [], flight: '' }; syncRun(n); T().runs.push(n); });
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Copy'),
      h('button', { onclick: () => dlg.close() }, 'Cancel'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- Runs tab ---------- */
function timeline(list) {
  const A = 6 * 60, B = 22 * 60;
  const axis = h('div', { class: 'tl-axis', 'aria-hidden': 'true' }, Array.from({ length: 16 }, (_, i) => h('span', {}, String(6 + i).padStart(2, '0'))));
  const rows = raceVehicles().map(v => {
    const vr = list.filter(r => r.vehicleId === v.id).sort((a, b) => a.start.localeCompare(b.start));
    return h('div', { class: 'tl-row' }, h('div', { class: 'tl-label' }, v.name),
      h('div', { class: 'tl-track' }, vr.map(r => {
        const s = toMin(r.start);
        const next = vr.find(o => o !== r && toMin(o.start) > s);
        const e = Math.min(B, r.end ? toMin(r.end) : (next ? toMin(next.start) : B));
        const left = Math.max(0, (s - A) / (B - A) * 100), w = Math.max(2, (e - Math.max(s, A)) / (B - A) * 100);
        return h('div', { class: 'tl-bar' + (problems(r).length ? ' bad' : '') + (r.critical ? ' crit' : '') + (r.end ? '' : ' open'), style: 'left:' + left + '%;width:' + w + '%', title: when(r) + ' ' + r.pickup + ' \u2192 ' + r.dropoff }, (r.pickup || '?') + ' \u2192 ' + (r.dropoff || '?'));
      })));
  });
  const none = list.filter(r => !r.vehicleId);
  return h('div', { class: 'card' }, axis, rows.length ? rows : h('p', { class: 'mute' }, 'Add vehicles on the Vehicles tab.'),
    none.length ? h('p', { class: 'flag warn' }, none.length + ' run(s) have no vehicle yet.') : null,
    h('p', { class: 'mute', style: 'margin:8px 0 0' }, 'Runs without an end time are drawn open, up to the next run of the same vehicle.'));
}

function runs(ctx) {
  const day = curDay();
  const list = raceRuns().filter(r => r.day === day.id).sort((a, b) => a.start.localeCompare(b.start));
  return h('div', {},
    bar(dayPills(ctx), [h('button', { onclick: () => copyRuns(ctx) }, 'Copy runs'), h('button', { class: 'primary', onclick: () => runDialog(null, ctx) }, '+ Add run')]),
    list.length ? h('div', { class: 'card' }, table(['When', 'Flight', 'Route', 'Vehicle', 'Passengers', 'Notes', 'Issues', ''], list.map(r => {
      const v = vehicleOf(r), p = problems(r);
      return [when(r), r.flight || '', (r.pickup || '?') + ' \u2192 ' + (r.dropoff || '?'),
        v ? h('div', {}, h('strong', {}, v.name), h('div', { class: 'mute' }, [v.driverName, v.driverPhone].filter(Boolean).join(' \u00b7 '))) : '',
        h('div', {}, (r.passengers || []).map(pName).join(', ') || '\u2014', h('div', { class: 'mute' }, seatsOf(r) + ' of ' + (v ? v.seats : '\u2014') + ' seats')),
        h('div', {}, r.critical ? h('span', { class: 'pill red', style: 'margin-right:4px' }, 'Critical') : null, r.notes || ''),
        p.length ? p.map(x => h('span', { class: 'pill red', style: 'margin:0 4px 4px 0' }, x)) : h('span', { class: 'ok' }, 'OK'),
        h('button', { onclick: () => runDialog(r, ctx) }, 'Edit')];
    }))) : h('div', { class: 'card empty' }, 'No runs on this day yet.'),
    h('div', { class: 'sectionlabel' }, 'Vehicle timeline \u00b7 ' + day.label),
    timeline(list));
}

/* ---------- Vehicles tab ---------- */
function vehicleDialog(v, ctx) {
  const isNew = !v;
  const x = v || { id: uid('v'), race: state.ui.race, name: '', type: 'Van', seats: 5, plate: '', driverName: '', driverPhone: '' };
  const types = [...state.options.vehicleTypes]; if (x.type && !types.includes(x.type)) types.push(x.type);
  const name = h('input', { value: x.name, placeholder: 'MPV 1' });
  const type = h('select', {}, types.map(t => h('option', { value: t, selected: t === x.type }, t)));
  const seats = h('input', { type: 'number', min: 1, value: x.seats });
  const plate = h('input', { value: x.plate || '' });
  const dName = h('input', { value: x.driverName || '' });
  const dPhone = h('input', { value: x.driverPhone || '' });
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'Add a vehicle' : 'Edit vehicle' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeBtn(dlg),
    h('h2', { style: 'font-size:24px;margin:0 0 6px' }, isNew ? 'Add a vehicle' : 'Edit vehicle'),
    h('p', { class: 'mute', style: 'margin:0 0 18px' }, 'Name, seats and driver details for one car of the weekend.'),
    h('div', { class: 'stack' },
      h('div', { class: 'two-col' }, h('label', {}, 'Name', name), h('label', {}, 'Type', type)),
      h('div', { class: 'two-col' }, h('label', {}, 'Seats', seats), h('label', {}, 'Registration', plate)),
      h('div', { class: 'two-col' }, h('label', {}, 'Driver name', dName), h('label', {}, 'Driver phone', dPhone))),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete ' + x.name + '? Its runs stay, without a vehicle.')) { T().vehicles = T().vehicles.filter(y => y !== v); T().runs.forEach(r => { if (r.vehicleId === x.id) r.vehicleId = ''; }); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim()) { alert('Name is required.'); return; }
          const s = +seats.value || 0;
          if (s < 1) { alert('Seats must be at least 1.'); return; }
          Object.assign(x, { name: name.value.trim(), type: type.value, seats: s, plate: plate.value.trim(), driverName: dName.value.trim(), driverPhone: dPhone.value.trim() });
          if (isNew) T().vehicles.push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, isNew ? 'Add vehicle' : 'Save'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  name.focus();
}

function dicCard() {
  const r = state.races.find(x => x.id === state.ui.race);
  const d = dic();
  const set = (k, v) => { r.driverInCharge = { ...(r.driverInCharge || { name: '', phone: '' }), [k]: v.trim() }; save(); };
  return h('div', { class: 'card' }, h('h2', {}, 'Driver in charge'),
    h('p', { class: 'mute' }, 'Escalation point for all drivers: the person to contact for planning and changes of plan. Shown on the driver sheets.'),
    h('div', { class: 'row', style: 'margin:0' },
      field('Name', h('input', { value: d.name, onchange: e => set('name', e.target.value) })),
      field('Phone', h('input', { value: d.phone, onchange: e => set('phone', e.target.value) }))));
}

function vehicles(ctx) {
  const list = raceVehicles();
  return h('div', {},
    bar(h('span', { class: 'mute', role: 'status' }, list.length + ' vehicle' + (list.length === 1 ? '' : 's') + ' on this event'), h('button', { class: 'primary', onclick: () => vehicleDialog(null, ctx) }, '+ Add vehicle')),
    dicCard(),
    h('div', { class: 'card' }, list.length ? table(['Vehicle', 'Type', 'Seats', 'Driver', 'Phone', 'Registration', ''], list.map(v => [h('strong', {}, v.name), v.type || '', v.seats, v.driverName || '', v.driverPhone || '', v.plate || '', h('button', { onclick: () => vehicleDialog(v, ctx) }, 'Edit')])) : h('div', { class: 'empty' }, 'No vehicles yet.')));
}

/* ---------- Flights tab ---------- */
let flightView = 'arrival';

function flightDialog(f, ctx) {
  const isNew = !f;
  const start = (state.races.find(r => r.id === state.ui.race) || {}).start || '';
  const x = f || { id: uid('f'), race: state.ui.race, personKind: '', personId: '', direction: flightView, transport: state.options.flightTransport[0], date: start, time: '', airport: '', flightNumber: '' };
  const oldPerson = { kind: x.personKind, id: x.personId };
  const who = h('select', { 'aria-label': 'Who is flying' }, h('option', { value: '' }, 'Choose a guest or staff member'),
    h('optgroup', { label: 'Guests' }, raceGuests().map(g => h('option', { value: 'guest:' + g.id, selected: x.personKind === 'guest' && x.personId === g.id }, g.name + (g.company ? ' \u00b7 ' + g.company : '')))),
    h('optgroup', { label: 'Staff' }, raceTeam().map(t => h('option', { value: 'staff:' + t.id, selected: x.personKind === 'staff' && x.personId === t.id }, t.name))));
  const dir = h('select', {}, [['arrival', 'Arrival'], ['departure', 'Departure']].map(([v, t]) => h('option', { value: v, selected: v === x.direction }, t)));
  const tr = h('select', {}, [...state.options.flightTransport, ...(state.options.flightTransport.includes(x.transport) ? [] : [x.transport])].map(t => h('option', { selected: t === x.transport }, t)));
  const date = h('input', { type: 'date', value: x.date });
  const time = h('input', { type: 'time', value: x.time || '' });
  const airport = h('input', { value: x.airport || '', placeholder: 'Milan Malpensa' });
  const num = h('input', { value: x.flightNumber || '', placeholder: 'AZ 123' });

  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'Add a flight' : 'Edit flight' });
  const syncPeople = (...ps) => ps.forEach(p => { if (p && p.kind === 'guest') { const g = guestById(p.id); if (g) syncGuestFlights(g); } });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeBtn(dlg),
    h('h2', { style: 'font-size:24px;margin:0 0 18px' }, isNew ? 'Add a flight' : 'Edit flight'),
    h('div', { class: 'stack' },
      h('label', {}, 'Who is flying', who),
      h('div', { class: 'two-col' }, h('label', {}, 'Direction', dir), h('label', {}, 'Transport', tr)),
      h('div', { class: 'two-col' }, h('label', {}, 'Date', date), h('label', {}, 'Time', time)),
      h('div', { class: 'two-col' }, h('label', {}, 'Airport', airport), h('label', {}, 'Flight number', num))),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete this flight?')) { T().flights = T().flights.filter(y => y !== f); syncPeople(oldPerson); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!who.value) { alert('Choose who is flying.'); return; }
          if (!date.value) { alert('Date is required.'); return; }
          if (!num.value.trim()) { alert('Flight number is required.'); return; }
          const [kind, id] = who.value.split(':');
          Object.assign(x, { personKind: kind, personId: id, direction: dir.value, transport: tr.value, date: date.value, time: time.value, airport: airport.value.trim(), flightNumber: num.value.trim() });
          if (isNew) T().flights.push(x);
          syncPeople(oldPerson, { kind, id });
          flightView = x.direction;
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function flights(ctx) {
  const list = raceFlights().filter(f => f.direction === flightView).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const pill = (v, label) => h('button', { 'aria-pressed': flightView === v ? 'true' : 'false', onclick: () => { flightView = v; ctx.rerender(); } }, label);
  const covered = f => {
    if (f.transport !== state.options.flightTransport[0]) return h('span', { class: 'mute' }, '\u2014');
    const day = state.days.find(d => d.race === state.ui.race && d.date === f.date);
    const n = raceRuns().filter(r => norm(r.flight) === norm(f.flightNumber) && (!day || r.day === day.id)).length;
    return n ? h('span', { class: 'pill green' }, n + ' run(s)') : h('span', { class: 'pill red' }, 'No run yet');
  };
  return h('div', {},
    bar(h('div', { class: 'daypills ol noprint', role: 'group', 'aria-label': 'Direction' }, pill('arrival', 'Arrivals'), pill('departure', 'Departures')),
      h('button', { class: 'primary', onclick: () => flightDialog(null, ctx) }, 'Add flight')),
    list.length ? h('div', { class: 'card' }, table(['Date', 'Time', 'Who', 'Flight', 'Airport', 'Transport', 'Run', ''], list.map(f => {
      const p = personOf(f);
      return [f.date, f.time || '', h('div', {}, h('strong', {}, p ? p.name : '(removed)'), h('div', { class: 'mute' }, f.personKind === 'staff' ? 'Staff' : (p && p.company) || 'Guest')), f.flightNumber, f.airport || '', f.transport, covered(f),
        h('button', { onclick: () => flightDialog(f, ctx) }, 'Edit')];
    }))) : h('div', { class: 'card empty' }, 'No ' + (flightView === 'arrival' ? 'arrivals' : 'departures') + ' recorded yet.'));
}

/* ---------- Driver sheets tab ---------- */
let sheetVehicle = '';

function sheets(ctx) {
  const day = curDay();
  const vs = raceVehicles();
  if (!vs.some(v => v.id === sheetVehicle)) sheetVehicle = vs[0] ? vs[0].id : '';
  const v = vs.find(z => z.id === sheetVehicle);
  const list = v ? raceRuns().filter(r => r.day === day.id && r.vehicleId === v.id).sort((a, b) => a.start.localeCompare(b.start)) : [];
  const opsLine = h('div', {}, 'Ops contact: ', h('span', {}, state.ui.ops || 'add your number'));
  const ops = h('input', { value: state.ui.ops || '', placeholder: '+39 ...', 'data-ro-ok': '1', 'aria-label': 'Your contact number', oninput: e => { state.ui.ops = e.target.value.trim(); opsLine.lastChild.textContent = state.ui.ops || 'add your number'; save(); } });

  const left = h('div', { class: 'noprint' },
    h('div', { class: 'sideLabel' }, 'Day'), dayPills(ctx, 'daygrid'),
    h('div', { class: 'sideLabel' }, 'Vehicle'),
    h('select', { 'aria-label': 'Vehicle', 'data-ro-ok': '1', style: 'width:100%;margin-bottom:18px', onchange: e => { sheetVehicle = e.target.value; ctx.rerender(); } }, vs.length ? vs.map(z => h('option', { value: z.id, selected: z.id === sheetVehicle }, z.name)) : h('option', { value: '' }, 'No vehicles yet')),
    h('div', { class: 'sideLabel' }, 'Your contact number'), ops,
    h('button', {
      class: 'primary', style: 'width:100%;margin-top:14px;padding:14px', disabled: !v, onclick: () => {
        const head = ['Day', 'Vehicle', 'Registration', 'Driver', 'Driver phone', 'Ops contact', 'Driver in charge', 'Driver in charge phone', 'Standby', 'Pickup', 'End', 'Flight', 'From', 'To', 'Passengers', 'Seats used', 'Seats', 'Critical', 'Notes'];
        const info = [day.label, v.name, v.plate || '', v.driverName || '', v.driverPhone || '', state.ui.ops || '', dic().name || '', dic().phone || ''];
        const rows = list.length ? list.map(r => [...info, r.standby || '', r.pickupTime || '', r.end || '', r.flight || '', r.pickup || '', r.dropoff || '', (r.passengers || []).map(pName).join('; '), seatsOf(r), v.seats, r.critical ? 'Yes' : '', r.notes || '']) : [[...info, '', '', '', '', '', '', '', 0, v.seats, '', '']];
        downloadXlsx('driver-sheet-' + v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + day.label.toLowerCase() + '.xlsx', 'Driver sheet ' + day.label, [head, ...rows]);
      }
    }, 'Export to Excel'));

  const right = v ? h('div', { class: 'card' },
    h('div', { class: 'eyebrow' }, day.label),
    h('h2', { style: 'font-size:28px;margin:4px 0' }, v.name),
    h('div', { class: 'mute' }, (v.type || 'Vehicle') + ' \u00b7 ' + v.seats + ' seats' + (v.plate ? ' \u00b7 ' + v.plate : '')),
    h('p', { style: 'margin:12px 0 4px' }, 'Driver: ' + (v.driverName ? v.driverName + (v.driverPhone ? ' \u00b7 ' + v.driverPhone : '') : 'not set')),
    h('div', {}, 'Driver in charge (escalation): ' + dicText()),
    opsLine,
    list.length ? h('div', { style: 'margin-top:16px' }, table(['When', 'Flight', 'From \u2192 to', 'Passengers', 'Notes'], list.map(r => [when(r), r.flight || '', (r.pickup || '?') + ' \u2192 ' + (r.dropoff || '?'),
      h('div', {}, (r.passengers || []).map(pName).join(', ') || '\u2014', h('div', { class: 'mute' }, seatsOf(r) + ' of ' + v.seats + ' seats')), (r.critical ? 'CRITICAL. ' : '') + (r.notes || '')]))) :
      h('p', { class: 'mute', style: 'margin-top:16px' }, 'No runs for this vehicle on ' + day.label + '.')) :
    h('div', { class: 'card empty' }, 'No vehicles yet. Add one on the Vehicles tab.');

  return h('div', { class: 'sheetgrid' }, left, right);
}

export const transportPages = [
  { path: '', label: 'Runs', render: runs },
  { path: 'vehicles', label: 'Vehicles', render: vehicles },
  { path: 'flights', label: 'Flights', render: flights },
  { path: 'sheets', label: 'Driver sheets', render: sheets }
];
