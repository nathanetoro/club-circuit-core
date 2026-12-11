import { createRemote } from './remote.js';

const KEY = 'club-circuit-core-v1';
const UIKEY = 'club-circuit-ui-v1';

// Deployed: the data is shared through the server (remote.js); only this browser's screen
// settings (selected event and day, clock) stay local. Preview: everything stays local.
export const sync = { status: 'local', detail: '', onChange: null, onStatus: null };
let remote = null;
const inPreview = () => !!(window.vibeops && window.vibeops.preview);
export const state = {};

// Set on every render from the signed-in role: a Host only sees their own guests.
export const scope = { host: false, hostId: null };

// Sample content (guests, slots, drivers...) exists only in the preview. A deployed app starts empty.
const SAMPLE = () => !!(window.vibeops && window.vibeops.preview);

export const uid = p => p + Math.random().toString(36).slice(2, 8);

function seed() {
  const days = [
    { id: 'd0', label: 'Thursday', date: '2027-04-01', race: 'r1' },
    { id: 'd1', label: 'Friday', date: '2027-04-02', race: 'r1' },
    { id: 'd2', label: 'Saturday', date: '2027-04-03', race: 'r1' },
    { id: 'd3', label: 'Sunday', date: '2027-04-04', race: 'r1' }
  ];
  const g = (name, company, pax, diet, day, time, flight, vip) => ({ id: uid('g'), name, company, pax, diet, day, time, flight, vip: !!vip, checkedIn: false, notes: '', race: 'r1' });
  const guests = [
    g('Alice Morgan', 'Northwind Ltd', 2, 'Vegetarian', 'd1', '09:30', 'BA 123', true),
    g('Ben Carter', 'Contoso', 1, 'None', 'd1', '10:15', 'LH 902'),
    g('Chloe Dubois', 'Fabrikam', 2, 'Gluten free', 'd1', '11:40', 'AF 441'),
    g('Daniel Weiss', 'Adatum', 1, 'Nut allergy', 'd1', '13:05', 'LX 318', true),
    g('Elena Rossi', 'Litware', 3, 'Vegan', 'd2', '08:50', 'AZ 205'),
    g('Farid Khan', 'Proseware', 1, 'Halal', 'd2', '10:20', 'EK 071'),
    g('Grace Lee', 'Tailspin', 2, 'None', 'd2', '12:00', 'SQ 322'),
    g('Hugo Martin', 'Woodgrove', 1, 'Lactose free', 'd2', '15:30', 'AF 1480'),
    g('Isla Novak', 'Contoso', 2, 'None', 'd3', '09:00', 'OK 501'),
    g('Jack Turner', 'Northwind Ltd', 1, 'Shellfish allergy', 'd3', '11:10', 'BA 307')
  ];
  const ex = (title, type, day, start, end, capacity) => ({ id: uid('x'), title, type, day, start, end, capacity, bookings: [], race: 'r1' });
  const experiences = [
    ex('Pit lane walk', 'Pit Lane Walk', 'd1', '11:00', '12:00', 10),
    ex('Paddock lunch', 'Other', 'd1', '12:30', '14:00', 20),
    ex('Garage tour', 'Garage Tour', 'd2', '10:30', '11:30', 10),
    ex('Driver meet & greet', 'Meet and Greet', 'd2', '13:00', '13:45', 6),
    ex('Grid walk', 'Race Watch', 'd3', '12:30', '13:15', 12),
    ex('Podium viewing', 'Race Watch', 'd3', '15:00', '16:00', 12)
  ];
  const add = (x, i, seats) => x.bookings.push({ guestId: guests[i].id, seats });
  add(experiences[0], 0, 2); add(experiences[0], 1, 1); add(experiences[0], 2, 2); add(experiences[0], 3, 1);
  add(experiences[0], 4, 3);
  add(experiences[1], 0, 2); add(experiences[1], 2, 2);
  add(experiences[2], 4, 3); add(experiences[2], 5, 1); add(experiences[2], 6, 2);
  add(experiences[3], 6, 2);
  add(experiences[4], 8, 2); add(experiences[4], 9, 1);
  guests.forEach(x => { x.email = x.name.split(' ')[0].toLowerCase() + '@example.com'; });
  guests.forEach((x, i) => {
    x.days = i % 3 === 0 ? ['d0', x.day] : [x.day];
    x.checkins = {};
    x.tags = x.diet && x.diet !== 'None' ? [x.diet] : [];
    x.category = ['Gold', 'Commercial Partner', 'VVIP'][i % 3];
    x.status = 'Confirmed';
    x.hostId = ['u1', 'u2', 'u3', ''][i % 4];
    x.pass = i % 2 ? 'P-' + (1000 + i) : '';
    x.archived = false;
  });
  return { event: { name: 'Grand Prix Weekend' }, days, guests: SAMPLE() ? guests : [], experiences: SAMPLE() ? experiences : [], ui: { day: 'd1', now: '10:45' } };
}

function seedInfo() {
  if (!SAMPLE()) return { locations: [], contacts: [], emergency: [] };
  return {
    locations: [
      { id: uid('l'), name: 'Hospitality suite', address: 'Paddock Club, Level 2', notes: 'Main guest base. Open 07:00\u201320:00.' },
      { id: uid('l'), name: 'Guest entrance', address: 'Gate 4', notes: 'Accreditation desk on the left.' }
    ],
    contacts: [
      { id: uid('c'), name: 'Sam Rivera', role: 'Guest operations lead', phone: '+00 000 000 001', email: 'sam@example.com' }
    ],
    emergency: [
      { id: uid('e'), name: 'Medical centre', role: 'Medical', phone: '+00 000 000 112', notes: 'Behind the paddock, Gate 2.' }
    ]
  };
}

function ensure() {
  if (!state.races) state.races = [{ id: 'r1', name: 'Formula 1 Mo\u00ebt & Chandon Australian Grand Prix 2027', venue: 'Albert Park Circuit, Melbourne', lat: -37.8497, lng: 144.968, start: '2027-04-02', end: '2027-04-04' }];
  state.days.forEach(d => { if (!d.race) d.race = state.races[0].id; });
  if (state.days[0] && state.days[0].date === '2025-05-23') {
    ['2027-04-02', '2027-04-03', '2027-04-04'].forEach((dt, i) => { if (state.days[i]) state.days[i].date = dt; });
    if (state.races[0].name === 'Grand Prix Weekend') Object.assign(state.races[0], { name: 'Formula 1 Mo\u00ebt & Chandon Australian Grand Prix 2027', venue: 'Albert Park Circuit, Melbourne', start: '2027-04-02', end: '2027-04-04' });
  }
  if (state.days.some(d => d.race === 'r1' && d.date === '2027-04-02') && !state.days.some(d => d.race === 'r1' && d.date === '2027-04-01')) {
    state.days.unshift({ id: 'd0', race: 'r1', label: 'Thursday', date: '2027-04-01' });
  }
  state.races.forEach(r => { if (r.lat === undefined) { const ap = /albert park/i.test(r.venue || ''); r.lat = ap ? -37.8497 : null; r.lng = ap ? 144.968 : null; } });
  state.races.forEach(r => { if (r.status === undefined) { r.status = 'Planning'; r.externalId = ''; } });
  state.races.forEach(r => { if (r.venue === undefined) r.venue = ''; if (!r.start) { r.start = state.days[0].date; r.end = state.days[state.days.length - 1].date; } });
  if (!state.ui.race || !state.races.find(r => r.id === state.ui.race)) state.ui.race = state.races[0].id;
  { const rd = state.days.filter(d => d.race === state.ui.race); if (!rd.find(d => d.id === state.ui.day) && rd[0]) state.ui.day = rd[0].id; }
  if (!state.show && !SAMPLE()) state.show = [];
  if (!state.show) {
    const it = (day, start, end, title, owner, notes) => ({ id: uid('s'), race: 'r1', day, start, end, title, owner, notes });
    state.show = [
      it('d1', '08:00', '09:00', 'Team briefing', 'Sam', 'Hospitality suite'),
      it('d1', '09:00', '11:00', 'Guest arrivals and check-in', 'Sam', 'Gate 4'),
      it('d1', '11:00', '12:00', 'Pit lane walk', 'Alex', 'Meet at the suite'),
      it('d1', '12:30', '14:00', 'Paddock lunch', 'Jo', 'Dietary list ready'),
      it('d2', '10:30', '11:30', 'Garage tour', 'Alex', '')
    ];
  }
  if (!state.lists) state.lists = { tasks: [], packing: [], accreditation: [], deliveries: [] };
  if (!state.transport && !SAMPLE()) state.transport = { drivers: [], vehicles: [], runs: [] };
  if (!state.transport) state.transport = {
    drivers: [{ id: 'dr1', name: 'Tom Baker', phone: '+00 000 000 201', race: 'r1' }, { id: 'dr2', name: 'Mia Chen', phone: '+00 000 000 202', race: 'r1' }],
    vehicles: [{ id: 'v1', name: 'Van 1', seats: 8, plate: 'AA 111 AA', race: 'r1' }, { id: 'v2', name: 'Minibus', seats: 16, plate: 'BB 222 BB', race: 'r1' }],
    runs: []
  };
  state.guests.forEach(g => {
    if (g.email === undefined) g.email = '';
    if (!g.race) g.race = state.races[0].id;
    if (g.company === undefined) g.company = '';
    if (!g.days) g.days = g.day ? [g.day] : [];
    if (!g.checkins) g.checkins = g.checkedIn && g.day ? { [g.day]: true } : {};
    if (!g.tags) g.tags = g.diet && g.diet !== 'None' ? [g.diet] : [];
    if (g.category === undefined) g.category = '';
    if (g.hostId === undefined) g.hostId = '';
    if (g.pass === undefined) g.pass = '';
    if (!g.status) g.status = 'Confirmed';
    if (g.archived === undefined) g.archived = false;
    if (g.language === undefined) g.language = '';
    if (g.phone === undefined) g.phone = '';
    if (!g.source) g.source = 'Manual';
    syncGuest(g);
  });
  state.experiences.forEach(e => { if (!e.race) e.race = state.races[0].id; });
  if (!state.messages && !SAMPLE()) state.messages = { templates: [], rules: [], queue: [], log: [] };
  if (!state.messages) state.messages = {
    templates: [
      { id: 't1', name: 'Arrival details', channel: 'email', subject: 'Your arrival on {{day}}', body: 'Hello {{name}},\n\nWe look forward to welcoming you on {{day}} at {{time}} (flight {{flight}}).\n\nSee you soon,\nThe hospitality team' },
      { id: 't2', name: 'Welcome', channel: 'email', subject: 'Welcome, {{name}}', body: 'Hello {{name}},\n\nYou are checked in. Enjoy the weekend!' }
    ],
    rules: [
      { id: 'ru1', name: 'Send arrival details to guests arriving', templateId: 't1', trigger: 'arrival', enabled: true },
      { id: 'ru2', name: 'Welcome checked-in guests', templateId: 't2', trigger: 'checkedin', enabled: false }
    ],
    queue: [],
    log: []
  };
  {
    // Templates and rules belong to an event, are bilingual and run on timed triggers.
    const M = state.messages, r0 = state.races[0].id;
    M.templates.forEach(t => {
      if (t.bodyEn === undefined) {
        t.bodyEn = (t.body || '').replace(/\{\{name\}\}/g, '{first_name}').replace(/\{\{day\}\}/g, '{day}').replace(/\{\{time\}\}/g, '{time}');
        t.bodyIt = ''; t.purpose = 'Other'; t.defaultLang = 'English';
      }
      if (!t.race) t.race = r0;
    });
    M.rules.forEach(r => {
      if (r.minutes === undefined) {
        r.trigger = { arrival: 'before_pickup', onrun: 'before_pickup', checkedin: 'checked_in', noshow: 'late' }[r.trigger] || r.trigger;
        r.minutes = 60; r.expType = ''; r.smsAfter = 10; r.quiet = false; r.active = r.enabled !== false;
      }
      if (!r.race) r.race = r0;
    });
    if (!M.settings) M.settings = { test: true, testNumber: '', quietStart: '21:00', quietEnd: '07:30', override: false, feedbackLink: '' };
  }
  ['drivers', 'vehicles'].forEach(k => state.transport[k].forEach(x => { if (!x.race) x.race = state.races[0].id; }));
  state.transport.vehicles.forEach(v => {
    if (v.type === undefined) v.type = 'Van';
    if (v.driverName === undefined) {
      const mine = state.transport.vehicles.filter(z => z.race === v.race);
      const d = state.transport.drivers.filter(z => z.race === v.race)[mine.indexOf(v)];
      v.driverName = d ? d.name : '';
      v.driverPhone = d ? d.phone : '';
    }
  });
  state.transport.runs.forEach(r => {
    if (r.pickupLoc === undefined) {
      r.standby = ''; r.pickupTime = r.start || ''; r.pickupLoc = r.pickup || ''; r.dropLoc = r.dropoff || '';
      r.notes = ''; r.critical = false; r.flight = (r.flightKey || '').split('|')[1] || '';
      r.passengers = (r.guestIds || []).map(id => ({ kind: 'guest', id }));
    }
    syncRun(r);
  });
  if (!state.transport.flights) state.transport.flights = [];
  if (!state.transport.flightsMigrated) {
    state.guests.forEach(g => {
      if (!g.flight) return;
      const d = state.days.find(y => y.id === g.day);
      state.transport.flights.push({ id: uid('f'), race: g.race, personKind: 'guest', personId: g.id, direction: 'arrival', transport: 'We provide', date: d ? d.date : '', time: g.time || '', airport: '', flightNumber: g.flight });
    });
    state.transport.flightsMigrated = true;
  }
  state.show.forEach(s => {
    if (!s.ownerIds) { s.ownerIds = []; s.ownerText = s.owner || ''; }
    if (s.location === undefined) s.location = '';
    if (!s.category) s.category = 'Operations';
    if (!s.status) s.status = 'Pending';
    if (!s.audience) s.audience = 'All staff';
    if (s.locked === undefined) s.locked = false;
  });
  state.lists.tasks.forEach(t => { if (t.heading === undefined) t.heading = ''; if (t.notes === undefined) t.notes = ''; });
  state.lists.packing.forEach(p => { if (!p.mode) { p.mode = 'fixed'; p.source = ''; p.container = ''; p.notes = ''; p.status = p.done ? 'Packed' : 'To get'; } });
  if (!state.templates) state.templates = { tasks: [] };
  if (!state.team) state.team = [{ id: 'u1', name: 'Nathan Rubinsztejn', email: 'nathanru@etoro.com', role: 'Admin', race: 'r1' }].concat(SAMPLE() ? [{ id: 'u2', name: 'Sam Rivera', email: 'sam@example.com', role: 'Ops', race: 'r1' }, { id: 'u3', name: 'Jo Alvarez', email: 'jo@example.com', role: 'Host', race: 'r1' }] : []);
  state.team.forEach(t => { if (!t.race) t.race = state.races[0].id; if (t.size === undefined) t.size = ''; if (t.org === undefined) t.org = ''; if (t.phone === undefined) t.phone = ''; if (t.role === 'Manager') t.role = 'Ops'; });
  { const add = []; state.races.forEach(r => { if (!state.team.some(t => t.race === r.id)) state.team.filter(t => t.race === state.races[0].id && t.role === 'Admin').forEach(t => add.push({ ...t, id: uid('u'), race: r.id })); }); state.team.push(...add); }
  if (!state.options) state.options = {
    diets: ['None', 'Vegetarian', 'Vegan', 'Gluten free', 'Halal', 'Kosher', 'Lactose free', 'Nut allergy', 'Shellfish allergy'],
    passTypes: ['Hospitality', 'Paddock', 'Pit lane', 'VIP', 'Staff'],
    accrStatus: ['Requested', 'Approved', 'Printed', 'Collected', 'Rejected'],
    deliveryStatus: ['Expected', 'Received', 'Issue'],
    expTypes: [{ name: 'Garage Tour', capacity: 10 }, { name: 'Pit Lane Walk', capacity: 10 }, { name: 'Race Watch', capacity: 12 }, { name: 'Meet and Greet', capacity: 6 }, { name: 'Other', capacity: 10 }]
  };
  const GUEST_TYPES = ['Agency Staff', 'Board Member', 'C-Level', 'Commercial Partner', 'Diamond', 'Employee', 'Employee (Host)', 'Gold', 'Guest of C-Level', 'Local MD', 'PI', 'Platinum', 'Platinum+', 'Prospect', 'Silver', 'VIP Host', 'VVIP'];
  if (!state.options.categories || state.options.categories.join('|') === 'Client|Partner|VIP|Media|Supplier') state.options.categories = GUEST_TYPES.slice();
  { const gmap = { Client: 'Commercial Partner', Partner: 'Commercial Partner', VIP: 'VVIP' }; state.guests.forEach(g => { if (g.category && !state.options.categories.includes(g.category)) g.category = gmap[g.category] || ''; }); }
  if (!state.options.guestStatus) state.options.guestStatus = ['Invited', 'Confirmed', 'Declined', 'Cancelled'];
  state.options.expTypes = state.options.expTypes.map(t => (typeof t === 'string' ? { name: t, capacity: 10 } : t));
  if (!state.options.vehicleTypes) state.options.vehicleTypes = ['Car', 'MPV', 'Van', 'Minibus', 'Coach'];
  if (!state.options.showCategories) state.options.showCategories = ['Setup', 'Guest experience', 'Transport', 'Catering', 'Operations', 'Teardown'];
  if (!state.options.locationTypes) state.options.locationTypes = ['Hotel', 'Meeting point', 'Venue', 'Restaurant', 'Other'];
  if (!state.options.packingSources) state.options.packingSources = ['Supplier', 'Office stock', 'Buy', 'Print', 'Borrow'];
  if (!state.options.packingStatuses) state.options.packingStatuses = ['To get', 'Ordered', 'Received', 'Packed'];
  if (!state.options.kit) state.options.kit = { shirts: 2, polos: 2 };
  if (!state.options.ticketTypes) state.options.ticketTypes = ['Paddock Club ticket', 'Grandstand ticket', 'Pit lane pass', 'Hospitality pass', 'Parking pass'];
  if (state.options.deliveryStatus.join('|') === 'Expected|Received|Issue') state.options.deliveryStatus = ['Ordered', 'In transit', 'Received', 'Issue'];
  state.lists.accreditation.forEach(a => {
    if (a.ticketType !== undefined) return;
    const g = state.guests.find(x => x.id === a.guestId);
    a.ticketType = a.pass || ''; a.label = g ? g.name : ''; a.mode = 'hand'; a.needed = 1;
    a.received = ['Printed', 'Collected'].includes(a.status) ? 1 : 0; a.notes = '';
  });
  state.lists.deliveries.forEach(d => {
    if (d.expected !== undefined) return;
    const day = state.days.find(x => x.id === d.day);
    d.expected = day ? day.date : ''; d.neededBy = ''; d.qty = 1; d.notes = ''; d.supplier = d.supplier || '';
    if (d.status === 'Expected') d.status = 'Ordered';
  });
  if (!state.options.eventStatuses || state.options.eventStatuses.join('|') === 'Planning|Live|Wrapped up') state.options.eventStatuses = ['Planning', 'Live', 'Closed'];
  state.races.forEach(r => { if (r.status === 'Wrapped up') r.status = 'Closed'; });
  if (!state.options.languages) state.options.languages = ['English', 'Italian'];
  if (!state.options.staffOrgs) state.options.staffOrgs = ['eToro', 'Agency'];
  if (!state.options.bookingStatuses) state.options.bookingStatuses = ['Booked', 'Attended', 'Cancelled'];
  if (!state.options.flightTransport) state.options.flightTransport = ['We provide', 'Guest arranges'];
  if (!state.options.recordSources) state.options.recordSources = ['Manual', 'Excel import', 'Integration'];
  if (!state.options.messagePurposes) state.options.messagePurposes = ['Experience reminder', 'Pickup details', 'Arrival welcome', 'Feedback request', 'Schedule change', 'Other'];
  if (!state.options.showStatuses) state.options.showStatuses = ['Pending', 'In progress', 'Done', 'Delayed'];
  if (!state.options.showAudiences) state.options.showAudiences = ['All staff', 'Hosts', 'Drivers', 'Management only'];
  if (!state.info) state.info = {};
  state.races.forEach(r => { if (!state.info[r.id]) state.info[r.id] = seedInfo(); });
}

const withoutUi = o => { const c = JSON.parse(JSON.stringify(o)); delete c.ui; return c; };

export async function init() {
  if (inPreview()) {
    let s = null;
    try { s = await window.vibeops.storage.get(KEY); } catch (e) { s = null; }
    Object.assign(state, s && s.guests ? s : seed());
    ensure();
    await save();
    return;
  }
  // Deployed: read the shared data. If that fails the page shows why; it never falls back to sample data.
  let ui = null;
  try { ui = await window.vibeops.storage.get(UIKEY); } catch (e) { ui = null; }
  remote = createRemote(state, {
    onChange: () => { if (sync.onChange) sync.onChange(); },
    onStatus: (s, d) => { sync.status = s; sync.detail = d || ''; if (sync.onStatus) sync.onStatus(); }
  });
  const loaded = await remote.load();
  const base = JSON.parse(JSON.stringify(loaded.doc));
  Object.assign(state, loaded.doc && loaded.doc.guests ? JSON.parse(JSON.stringify(loaded.doc)) : withoutUi(seed()));
  state.ui = Object.assign({ day: 'd1', now: '10:45' }, (ui && ui.ui) || {});
  if (!state.team || !state.team.length) {
    // First start of a fresh app: the owner and the person who opened it become Admins, so nobody is locked out.
    const owner = { id: 'u1', name: 'Nathan Rubinsztejn', email: 'nathanru@etoro.com', role: 'Admin', race: 'r1' };
    state.team = [owner];
    try {
      const r = await fetch('/.auth/me');
      const j = await r.json();
      const p = Array.isArray(j) ? j[0] : j;
      const em = ((p && p.user_id) || '').trim();
      if (em && em.toLowerCase() !== owner.email) {
        const nm = em.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        state.team.push({ id: 'u_' + em.toLowerCase().replace(/[^a-z0-9]/g, ''), name: nm, email: em, role: 'Admin', race: 'r1' });
      }
    } catch (e) { /* the owner is enough */ }
  }
  ensure();
  remote.start(base, loaded.version);
  await save();
}

export async function save() {
  if (inPreview()) {
    try { await window.vibeops.storage.set(KEY, JSON.parse(JSON.stringify(state))); } catch (e) { /* storage unavailable */ }
    return;
  }
  try { await window.vibeops.storage.set(UIKEY, { ui: state.ui }); } catch (e) { /* storage unavailable */ }
  if (remote) remote.schedule();
}

// In the deployed app this empties the shared data for everyone.
export async function resetData() {
  const ui = state.ui;
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, inPreview() ? seed() : withoutUi(seed()));
  state.ui = inPreview() ? state.ui : Object.assign({ day: 'd1', now: '10:45' }, ui || {});
  ensure();
  await save();
}

export const newRace = opts => {
  const o = typeof opts === 'string' ? { name: opts } : opts;
  const ds = (o.dates && o.dates.length ? [...o.dates] : [0, 1, 2].map(i => new Date(Date.now() + i * 864e5).toISOString().slice(0, 10))).sort();
  const r = { id: uid('r'), name: o.name, venue: o.venue || '', lat: o.lat == null ? null : o.lat, lng: o.lng == null ? null : o.lng, start: o.start || ds[0], end: o.end || ds[ds.length - 1], status: o.status || 'Planning', externalId: o.externalId || '' };
  // Every Admin gets the new event, and so does the person who created it.
  const seen = new Set(), staff = [];
  state.team.filter(t => t.role === 'Admin').forEach(t => { const k = t.email.toLowerCase(); if (!seen.has(k)) { seen.add(k); staff.push(t); } });
  if (o.creatorEmail) { const c = state.team.find(t => t.email.toLowerCase() === o.creatorEmail.toLowerCase()); if (c && !seen.has(c.email.toLowerCase())) staff.push(c); }
  state.team.push(...staff.map(t => ({ ...t, id: uid('u'), race: r.id })));
  const wd = dt => new Date(dt + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' });
  const dup = new Set(ds.map(wd)).size < ds.length; // same weekday twice: add the date to the label
  ds.forEach(dt => state.days.push({ id: uid('d'), race: r.id, date: dt, label: dup ? wd(dt).slice(0, 3) + ' ' + new Date(dt + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : wd(dt) }));
  state.races.push(r);
  state.info[r.id] = { locations: [], contacts: [], emergency: [] };
  setRace(r.id);
  return r;
};

export function deleteRace(id) {
  if (state.races.length < 2) return false;
  state.races = state.races.filter(r => r.id !== id);
  delete state.info[id];
  state.days = state.days.filter(d => d.race !== id);
  state.team = state.team.filter(t => t.race !== id);
  state.transport.drivers = state.transport.drivers.filter(x => x.race !== id);
  state.transport.vehicles = state.transport.vehicles.filter(x => x.race !== id);
  state.transport.flights = state.transport.flights.filter(x => x.race !== id);
  state.guests = state.guests.filter(g => g.race !== id);
  state.experiences = state.experiences.filter(e => e.race !== id);
  state.show = state.show.filter(s => s.race !== id);
  state.transport.runs = state.transport.runs.filter(r => r.race !== id);
  for (const k of Object.keys(state.lists)) state.lists[k] = state.lists[k].filter(i => i.race !== id);
  state.messages.templates = state.messages.templates.filter(t => t.race !== id);
  state.messages.rules = state.messages.rules.filter(r => r.race !== id);
  state.messages.queue = state.messages.queue.filter(q => q.race !== id);
  state.messages.log = state.messages.log.filter(l => l.race !== id);
  if (state.ui.race === id) setRace(state.races[0].id);
  return true;
}

export const raceDays = () => state.days.filter(d => d.race === state.ui.race).sort((a, b) => a.date.localeCompare(b.date));

export function dayUsage(id) {
  const lists = Object.values(state.lists).reduce((n, l) => n + l.filter(i => i.day === id).length, 0);
  return {
    guests: state.guests.filter(g => (g.days || []).includes(id)).length,
    experiences: state.experiences.filter(e => e.day === id).length,
    runOfShow: state.show.filter(s => s.day === id).length,
    runs: state.transport.runs.filter(r => r.day === id).length,
    checklistItems: lists
  };
}

export function deleteDay(id) {
  if (raceDays().length < 2) return false;
  state.experiences = state.experiences.filter(e => e.day !== id);
  state.show = state.show.filter(s => s.day !== id);
  state.transport.runs = state.transport.runs.filter(r => r.day !== id);
  for (const k of Object.keys(state.lists)) state.lists[k] = state.lists[k].filter(i => i.day !== id);
  state.guests.forEach(g => { if ((g.days || []).includes(id)) { g.days = g.days.filter(x => x !== id); if (g.checkins) delete g.checkins[id]; } });
  state.days = state.days.filter(d => d.id !== id);
  if (state.ui.day === id) state.ui.day = raceDays()[0].id;
  return true;
}
export const raceTeam = () => state.team.filter(t => t.race === state.ui.race);
export function setRace(id) {
  state.ui.race = id;
  const d = raceDays()[0];
  if (d) state.ui.day = d.id;
}
// Keeps the derived fields of a run in step (other pages read start, end, pickup, dropoff, guestIds).
// The end time is optional: a run without one is open-ended.
export function syncRun(r) {
  const toM = t => { if (!/^\d{1,2}:\d{2}$/.test(t || '')) return null; const [a, b] = t.split(':').map(Number); return a * 60 + b; };
  const hh = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const sb = toM(r.standby), pk = toM(r.pickupTime);
  const s = sb != null && pk != null ? Math.min(sb, pk) : (sb != null ? sb : pk);
  const base = s == null ? 0 : s;
  r.start = hh(base);
  r.end = /^\d{1,2}:\d{2}$/.test(r.endTime || '') ? r.endTime : '';
  r.pickup = r.pickupLoc || '';
  r.dropoff = r.dropLoc || '';
  r.guestIds = (r.passengers || []).filter(p => p.kind === 'guest').map(p => p.id);
}

// A guest's flight and arrival time come from their first arrival flight (Transport > Flights).
export function syncGuestFlights(g) {
  const fs = state.transport.flights.filter(f => f.personKind === 'guest' && f.personId === g.id && f.direction === 'arrival')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  g.flight = fs[0] ? fs[0].flightNumber : '';
  g.time = fs[0] ? fs[0].time : '';
}

export const showOwners = s => {
  const names = (s.ownerIds || []).map(id => (state.team.find(t => t.id === id) || {}).name).filter(Boolean);
  return names.length ? names.join(', ') : (s.ownerText || '');
};

const hostOk = g => !scope.host || g.hostId === scope.hostId;
export const allRaceGuests = () => state.guests.filter(g => g.race === state.ui.race && hostOk(g));
export const raceGuests = () => state.guests.filter(g => g.race === state.ui.race && !g.archived && hostOk(g));
export const attending = dayId => raceGuests().filter(g => (g.days || []).includes(dayId));
export const isIn = (g, dayId) => !!(g.checkins && g.checkins[dayId]);

// Keeps derived fields in step: diet text (used by other pages), arrival day, day order.
export function syncGuest(g) {
  g.tags = g.tags || [];
  g.diet = g.tags.join(', ') || 'None';
  const order = state.days.filter(d => d.race === g.race).map(d => d.id);
  g.days = (g.days || []).filter(id => order.includes(id)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  g.day = g.days[0] || g.day;
  g.pax = g.pax || 1;
}
export const slotTitle = x => {
  const d = state.days.find(y => y.id === x.day);
  return x.type + ' \u00b7 ' + (d ? d.label : '') + ' \u00b7 ' + x.start + '\u2013' + x.end + ' \u00b7 ' + x.capacity + ' people';
};
// Run of show audiences are the guest categories, plus "All staff".
export const audiences = () => ['All staff', ...state.options.categories];
export const raceExps = () => state.experiences.filter(e => e.race === state.ui.race);

export const guestById = id => state.guests.find(x => x.id === id);
// Cancelled bookings no longer use a seat.
export const seatsUsed = x => x.bookings.reduce((n, b) => n + (b.status === 'Cancelled' ? 0 : b.seats), 0);
