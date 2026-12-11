import { state, save, uid, deleteRace, raceDays, dayUsage, deleteDay, newRace, setRace, audiences } from '../store.js';
import { h, field, table, openDialog, closeX } from '../ui.js';
import { eventDialog, dateRange, mapsUrl } from '../eventdialog.js';
import { downloadXlsx, readXlsx } from '../xlsx.js';
import { fmtDate } from '../clock.js';
import { role, currentEmail } from '../auth.js';

const isAdmin = () => role() === 'admin';

function intro(eyebrow, title, sub, actions) {
  return h('div', { class: 'toolbar', style: 'align-items:flex-end;margin-bottom:16px' },
    h('div', {}, h('div', { class: 'sectionlabel', style: 'margin:0 0 4px' }, eyebrow), h('h2', { style: 'font-size:34px;margin:0 0 6px;letter-spacing:-.5px' }, title), h('div', { class: 'mute', style: 'max-width:540px' }, sub)),
    actions ? h('div', { class: 'row', style: 'margin:0' }, actions) : null);
}

/* =================== EVENTS =================== */
const HEAD = ['Event name', 'Circuit', 'Start date', 'End date', 'Status', 'External ID', 'Latitude', 'Longitude'];

// Excel gives dates as text or as a serial number; return yyyy-mm-dd or ''.
function toIso(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((+s - 25569) * 864e5)).toISOString().slice(0, 10);
  const t = Date.parse(s + ' UTC');
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

function exportEvents() {
  downloadXlsx('events.xlsx', 'Events', [HEAD, ...state.races.map(r => [r.name, r.venue || '', r.start, r.end, r.status || '', r.externalId || '', r.lat == null ? '' : r.lat, r.lng == null ? '' : r.lng])]);
}

async function importEvents(file, ctx) {
  if (!/\.xlsx$/i.test(file.name)) { alert('Please choose an .xlsx file. In Excel: File \u2192 Save as \u2192 Excel Workbook (.xlsx). Use Export to get a template.'); return; }
  let rows;
  try { rows = await readXlsx(file); } catch (e) { alert('Could not read the file: ' + e.message + '.'); return; }
  const head = (rows[0] || []).map(x => String(x).trim().toLowerCase());
  const col = (...n) => head.findIndex(x => n.includes(x));
  const ix = { name: col('event name', 'name'), venue: col('circuit', 'venue'), start: col('start date', 'start'), end: col('end date', 'end'), status: col('status'), ext: col('external id', 'externalid'), lat: col('latitude', 'lat'), lng: col('longitude', 'lng') };
  if (ix.name < 0 || ix.start < 0 || ix.end < 0) { alert('The first row needs the columns "Event name", "Start date" and "End date". Use Export to get a template.'); return; }
  const keep = state.ui.race;
  let added = 0, skipped = 0;
  rows.slice(1).forEach(r => {
    const get = i => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
    const start = toIso(r[ix.start]), end = toIso(r[ix.end]);
    const nm = get(ix.name);
    if (!nm || !start || !end || start > end || state.races.some(x => x.name === nm && x.start === start)) { skipped++; return; }
    const lat = get(ix.lat), lng = get(ix.lng);
    newRace({ name: nm, venue: get(ix.venue), start, end, dates: dateRange(start, end), status: get(ix.status) || undefined, externalId: get(ix.ext), lat: lat !== '' && !Number.isNaN(+lat) ? +lat : null, lng: lng !== '' && !Number.isNaN(+lng) ? +lng : null, creatorEmail: currentEmail() });
    added++;
  });
  setRace(keep);
  save(); ctx.rerender();
  alert('Imported ' + added + ' event(s)' + (skipped ? ', skipped ' + skipped + ' (missing data, wrong dates or already there)' : '') + '.');
}

function events(ctx) {
  const file = h('input', { type: 'file', accept: '.xlsx', style: 'display:none', 'aria-label': 'Import events', onchange: e => { if (e.target.files[0]) importEvents(e.target.files[0], ctx); e.target.value = ''; } });
  const canCreate = isAdmin() || role() === 'ops';

  const dFrom = h('input', { type: 'date', required: true });
  const dTo = h('input', { type: 'date' });
  const dl = h('input', { placeholder: 'Only for a single day' });
  const dayForm = h('form', {
    class: 'row', onsubmit: e => {
      e.preventDefault();
      const have = new Set(raceDays().map(d => d.date));
      const dates = dateRange(dFrom.value, dTo.value || dFrom.value).filter(x => !have.has(x));
      if (!dates.length) { alert('Those days already exist (or the dates are not valid).'); return; }
      dates.forEach(dt => state.days.push({ id: uid('d'), race: state.ui.race, date: dt, label: dates.length === 1 && dl.value.trim() ? dl.value.trim() : new Date(dt + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' }) }));
      save(); ctx.rerender();
    }
  }, field('From', dFrom), field('To (optional)', dTo), field('Label', dl), h('button', { class: 'primary', type: 'submit' }, 'Add day(s)'));

  const rows = state.races.map(r => {
    const selected = r.id === state.ui.race;
    const closed = r.status === 'Closed';
    return h('div', { class: 'evrow' },
      h('div', {},
        h('div', {}, h('strong', {}, r.name), h('span', { class: 'badge', style: 'margin-left:8px;text-transform:uppercase' }, r.status || 'Planning'), selected ? h('span', { class: 'tag', style: 'margin-left:8px' }, 'Selected') : null),
        h('div', { class: 'mute' }, [r.venue, fmtDate(r.start) + ' \u2013 ' + fmtDate(r.end) + ' ' + r.end.slice(0, 4), r.externalId && 'ID ' + r.externalId].filter(Boolean).join(' \u00b7 '),
          r.lat != null ? h('span', {}, ' \u00b7 ', h('a', { href: mapsUrl(r), target: '_blank', rel: 'noopener' }, 'Map')) : null)),
      h('div', { class: 'row', style: 'margin:0;flex-wrap:nowrap' },
        selected
          ? h('button', { class: 'linkbtn', title: closed ? 'Set the status back to ' + (state.options.eventStatuses[0] || 'Planning') : 'Closed means no additional work is needed', onclick: () => { r.status = closed ? (state.options.eventStatuses[0] || 'Planning') : 'Closed'; save(); ctx.rerender(); } }, closed ? 'Reopen' : 'Close')
          : h('button', { class: 'linkbtn', onclick: () => { setRace(r.id); save(); ctx.rerender(); } }, 'Open'),
        h('button', { class: 'linkbtn', onclick: () => eventDialog(ctx.rerender, r) }, '\u270e Edit'),
        h('button', {
          class: 'linkbtn danger', 'aria-label': 'Delete ' + r.name, disabled: !isAdmin(), title: isAdmin() ? '' : 'Only Admins can delete events',
          onclick: () => { if (confirm('Delete "' + r.name + '" and everything in it (guests, experiences, days, team assignments, drivers, vehicles, flights, information, run of show, runs, checklists, messages)?')) { if (!deleteRace(r.id)) alert('You need at least one event.'); save(); ctx.rerender(); } }
        }, '\ud83d\uddd1')));
  });

  return h('div', {},
    intro('Weekends', 'Events', 'Each race weekend is an event. Every screen in the console shows the event you have selected.', [
      h('span', { class: 'noprint' }, h('button', { class: 'linkbtn', title: 'Download as Excel (also a template)', onclick: exportEvents }, '\u2193 Excel')),
      h('button', { class: 'linkbtn', disabled: !canCreate, onclick: () => file.click() }, '\u2191 Import'), file,
      h('button', { class: 'primary', disabled: !canCreate, style: 'padding:14px 22px', onclick: () => eventDialog(ctx.rerender) }, '+ New event')]),
    h('div', { class: 'card', style: 'padding:0' }, rows),
    h('div', { class: 'card' }, h('h2', {}, 'Days of the selected event'), h('p', { class: 'mute' }, 'Each event has its own days, including preparation days before the weekend. Change the event with "Open" above or in the header.'),
      table(['Label', 'Date', ''], raceDays().map(d => [
        h('input', { value: d.label, 'aria-label': 'Day label', onchange: e => { d.label = e.target.value.trim() || d.label; save(); ctx.rerender(); } }),
        h('input', { type: 'date', value: d.date, 'aria-label': 'Date', onchange: e => { d.date = e.target.value || d.date; save(); ctx.rerender(); } }),
        h('button', {
          class: 'danger', onclick: () => {
            const u = dayUsage(d.id);
            const msg = 'Delete ' + d.label + '? This also removes: ' + u.experiences + ' experience(s), ' + u.runOfShow + ' run-of-show item(s), ' + u.runs + ' run(s), ' + u.checklistItems + ' checklist item(s), and takes the day off ' + u.guests + ' guest(s).';
            if (confirm(msg)) { if (!deleteDay(d.id)) alert('An event needs at least one day.'); save(); ctx.rerender(); }
          }
        }, 'Delete')])),
      h('div', { style: 'margin-top:12px' }, dayForm)));
}

/* =================== TEAM =================== */
const ROLES = ['Admin', 'Ops', 'Host', 'Viewer'];
const ROLE_TEXT = [['Admin', 'Everything, including team and data'], ['Ops', 'Create and edit the events they are assigned to'], ['Host', 'Only their guests, plus all-staff schedule items'], ['Viewer', 'Read only']];
const raceName = id => (state.races.find(r => r.id === id) || {}).name || '';

// One person = all their records (one per event they work on).
function people() {
  const m = new Map();
  state.team.forEach(t => {
    const k = t.email.toLowerCase();
    if (!m.has(k)) m.set(k, { email: t.email, name: t.name, role: t.role, size: t.size || '', org: t.org || '', phone: t.phone || '', records: [] });
    m.get(k).records.push(t);
  });
  return [...m.values()];
}
const adminCount = () => people().filter(p => p.role === 'Admin').length;
const nameFromEmail = e => e.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

function setUserEvents(p, raceIds, name, size, roleName, org, phone) {
  state.team.filter(t => t.email.toLowerCase() === p.email.toLowerCase()).forEach(t => { t.name = name; t.size = size; t.role = roleName; t.org = org; t.phone = phone; });
  state.team = state.team.filter(t => t.email.toLowerCase() !== p.email.toLowerCase() || raceIds.includes(t.race));
  raceIds.forEach(id => { if (!state.team.some(t => t.email.toLowerCase() === p.email.toLowerCase() && t.race === id)) state.team.push({ id: uid('u'), name, email: p.email, role: roleName, race: id, size, org, phone }); });
}

function eventChecks(selected) {
  return state.races.map(r => ({ r, el: h('input', { type: 'checkbox', checked: selected.includes(r.id) }) }));
}
const checkRow = c => h('label', { class: 'lockrow', style: 'text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink);font-weight:600' }, c.r.name, c.el);

function userDialog(p, ctx) {
  const name = h('input', { value: p.name });
  const size = h('select', {}, ['', 'S', 'M', 'L', 'XL'].map(z => h('option', { value: z, selected: z === p.size }, z || 'No size')));
  const orgs = [...state.options.staffOrgs]; if (p.org && !orgs.includes(p.org)) orgs.push(p.org);
  const org = h('select', {}, h('option', { value: '' }, 'Not set'), orgs.map(o => h('option', { value: o, selected: o === p.org }, o)));
  const phone = h('input', { value: p.phone, placeholder: '+39 ...' });
  const checks = eventChecks(p.records.map(r => r.race));
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': 'Events for ' + p.name });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('h2', { style: 'font-size:24px;margin:0 0 4px' }, p.name), h('p', { class: 'mute', style: 'margin:0 0 18px' }, p.email + ' \u00b7 ' + p.role),
    h('div', { class: 'stack' },
      h('label', {}, 'Name', name),
      h('div', { class: 'two-col' }, h('label', {}, 'Organisation', org), h('label', {}, 'Kit size', size)),
      h('label', {}, 'Phone (WhatsApp / SMS)', phone),
      h('label', {}, 'Events', h('div', { class: 'stack', style: 'gap:8px;margin-top:6px' }, checks.map(checkRow)))),
    h('div', { class: 'dlg-foot' },
      h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (p.role === 'Admin' && adminCount() < 2) { alert('There must be at least one Admin.'); return; } if (confirm('Remove ' + p.name + ' from the team?')) { state.team = state.team.filter(t => t.email.toLowerCase() !== p.email.toLowerCase()); save(); dlg.close(); ctx.rerender(); } } }, 'Remove user'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          const ids = checks.filter(c => c.el.checked).map(c => c.r.id);
          if (!ids.length) { alert(p.role === 'Admin' ? 'An Admin needs at least one event. Pick an event.' : 'Pick at least one event, or remove the user.'); return; }
          setUserEvents(p, ids, name.value.trim() || p.name, size.value, p.role, org.value, phone.value.trim());
          save(); dlg.close(); ctx.rerender();
        }
      }, 'Save'))));
  openDialog(dlg);
}

function inviteDialog(ctx) {
  const email = h('input', { type: 'email', placeholder: 'name@company.com', style: 'width:100%' });
  const rl = h('select', {}, ROLES.map(r => h('option', { value: r, selected: r === 'Ops' }, r)));
  const checks = eventChecks([]);
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': 'Invite a user' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() }, closeX(dlg),
    h('h2', { style: 'font-size:24px;margin:0 0 4px' }, 'Invite a user'),
    h('p', { class: 'mute', style: 'margin:0 0 18px' }, 'They receive an email invite. Access is invite only.'),
    h('div', { class: 'stack' },
      h('label', {}, 'Email address', email),
      h('label', {}, 'Role', rl),
      h('label', {}, 'Events', h('div', { class: 'stack', style: 'gap:8px;margin-top:6px' }, checks.map(checkRow)))),
    h('p', { class: 'mute', style: 'font-size:12px;margin:12px 0 0' }, 'The invite email is added to Messages \u2192 Send queue for approval (sending is simulated for now). Signing in to the app is granted in the project\u2019s App Access. Admins get every event.'),
    h('div', { class: 'dlg-foot' },
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          const em = email.value.trim();
          if (!/^\S+@\S+\.\S+$/.test(em)) { alert('Enter a valid email address.'); return; }
          if (state.team.some(t => t.email.toLowerCase() === em.toLowerCase())) { alert('This person is already in the team. Use their "Events" button to change their events.'); return; }
          const ids = rl.value === 'Admin' ? state.races.map(r => r.id) : checks.filter(c => c.el.checked).map(c => c.r.id);
          if (!ids.length) { alert('Pick at least one event.'); return; }
          const nm = nameFromEmail(em);
          ids.forEach(id => state.team.push({ id: uid('u'), name: nm, email: em, role: rl.value, race: id, size: '', org: '' }));
          state.messages.queue.push({
            id: uid('q'), race: state.ui.race, key: 'invite|' + uid(''), channel: 'email', guestId: '', guestName: '(invite)', to: em, ruleName: 'Invite',
            subject: 'You are invited to Club Circuit Core',
            body: 'Hello,\n\nYou have been invited to Club Circuit Core as ' + rl.value + ' for: ' + ids.map(raceName).join(', ') + '.\n\nOpen the app: ' + location.href.split('#')[0] + '\n\nSign in with your company account.\n'
          });
          save(); dlg.close(); ctx.rerender();
          alert('Added ' + nm + ' as ' + rl.value + '. The invite email is waiting in Messages \u2192 Send queue.');
        }
      }, 'Send invite'))));
  openDialog(dlg);
  email.focus();
}

function team(ctx) {
  const list = people();
  return h('div', {},
    intro('Access', 'Team', 'Invite people, give them a role and assign the events they work on.', [h('button', { class: 'primary', style: 'padding:14px 22px', onclick: () => inviteDialog(ctx) }, 'Invite user')]),
    h('div', { class: 'flag warn' }, 'Admins and Ops can change the shared data; everyone else is read-only, and the server enforces that. What each role is shown (a Host sees only their own guests, an Ops person only their events) is hidden on screen only, not secured. Ops can edit any event\u2019s data on the server.'),
    h('div', { class: 'card', style: 'padding:0' }, list.map(p => h('div', { class: 'evrow' },
      h('div', {}, h('strong', {}, p.name), h('div', { class: 'mute' }, p.email + (p.org ? ' \u00b7 ' + p.org : '')), h('div', { class: 'mute', style: 'font-size:12px;margin-top:6px' }, p.records.map(r => raceName(r.race)).join(' \u00b7 ') || 'No events')),
      h('div', { class: 'row', style: 'margin:0;flex-wrap:nowrap;align-items:center' },
        h('select', {
          'aria-label': 'Role of ' + p.name, onchange: e => {
            if (p.role === 'Admin' && adminCount() < 2 && e.target.value !== 'Admin') { alert('There must be at least one Admin.'); ctx.rerender(); return; }
            p.records.forEach(r => { r.role = e.target.value; });
            if (e.target.value === 'Admin') state.races.forEach(r => { if (!state.team.some(t => t.email.toLowerCase() === p.email.toLowerCase() && t.race === r.id)) state.team.push({ id: uid('u'), name: p.name, email: p.email, role: 'Admin', race: r.id, size: p.size, org: p.org }); });
            save(); ctx.rerender();
          }
        }, ROLES.map(r => h('option', { value: r, selected: r === p.role }, r))),
        h('button', { class: 'linkbtn', onclick: () => userDialog(p, ctx) }, '\ud83d\udcc5 Events'))))),
    h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(200px,1fr))' }, ROLE_TEXT.map(([r, t]) => h('div', { class: 'card', style: 'margin:0' }, h('div', { class: 'eyebrow', style: 'font-size:11px' }, r), h('div', { class: 'mute', style: 'margin-top:6px' }, t)))));
}

/* =================== EXPERIENCES (types) =================== */
function typesEditor(ctx) {
  const types = state.options.expTypes;
  const newName = h('input', { placeholder: 'Add an experience, e.g. Podium Tour', 'aria-label': 'New experience type' });
  const newCap = h('input', { type: 'number', min: 1, value: 10, 'aria-label': 'People' });
  const add = () => { const n = newName.value.trim(); if (!n) return; if (types.some(t => t.name.toLowerCase() === n.toLowerCase())) { alert('That experience already exists.'); return; } types.push({ name: n, capacity: Math.max(1, +newCap.value || 10) }); save(); ctx.rerender(); };
  return h('div', {},
    intro('Experiences', 'What the weekend offers', 'Every experience you run, with the number of people it holds. New slots start with these numbers; slots already created keep their own.'),
    h('div', { class: 'card', style: 'padding:22px;max-width:760px' },
      h('div', { class: 'cardhead' }, h('strong', {}, types.length + ' experience' + (types.length === 1 ? '' : 's')), h('span', { class: 'code' }, 'People each')),
      types.map(t => h('div', { class: 'typerow' },
        h('input', { value: t.name, 'aria-label': 'Experience name', onchange: e => { const n = e.target.value.trim(); if (n) t.name = n; save(); ctx.rerender(); } }),
        h('input', { type: 'number', min: 1, value: t.capacity, 'aria-label': 'People for ' + t.name, onchange: e => { t.capacity = Math.max(1, +e.target.value || t.capacity); save(); ctx.rerender(); } }),
        h('span', { class: 'mute' }, 'people'),
        h('button', { class: 'linkbtn', 'aria-label': 'Remove ' + t.name, onclick: () => { state.options.expTypes = types.filter(y => y !== t); save(); ctx.rerender(); } }, '\u00d7'))),
      h('form', { class: 'addrow', style: 'border-top:1px solid var(--line);padding-top:16px;margin-top:6px', onsubmit: e => { e.preventDefault(); add(); } }, newName, newCap, h('button', { class: 'linkbtn', type: 'submit' }, 'Add'))));
}

/* =================== LISTS =================== */
// A list of options shown as chips, with an "Add an option" row.
function listCard(ctx, title, code, get, add, remove, note) {
  const input = h('input', { placeholder: 'Add an option', 'aria-label': 'Add an option to ' + title });
  return h('div', { class: 'card' },
    h('div', { class: 'cardhead' }, h('h3', {}, title), h('span', { class: 'code' }, code)),
    h('div', {}, get().map(v => h('span', { class: 'chipx' }, v, h('button', { type: 'button', 'aria-label': 'Remove ' + v, onclick: () => { remove(v); save(); ctx.rerender(); } }, '\u00d7')))),
    note ? h('p', { class: 'mute', style: 'font-size:12px;margin:0 0 8px' }, note) : null,
    h('form', { class: 'addrow', onsubmit: e => { e.preventDefault(); const t = input.value.trim(); if (t && !get().includes(t)) { add(t); save(); ctx.rerender(); } } }, input, h('button', { class: 'linkbtn', type: 'submit' }, 'Add')));
}

function fixedCard(title, code, values, note) {
  return h('div', { class: 'card' }, h('div', { class: 'cardhead' }, h('h3', {}, title), h('span', { class: 'code' }, code)),
    h('div', {}, values.map(v => h('span', { class: 'chipx' }, v))), h('p', { class: 'mute', style: 'font-size:12px;margin:0' }, note));
}

function kitCard() {
  const k = state.options.kit;
  const num = key => h('input', { type: 'number', min: 0, value: k[key], style: 'width:90px', onchange: e => { k[key] = Math.max(0, +e.target.value || 0); save(); } });
  return h('div', { class: 'card' }, h('div', { class: 'cardhead' }, h('h3', {}, 'Staff kit per person'), h('span', { class: 'code' }, 'KIT')),
    h('p', { class: 'mute', style: 'font-size:13px' }, 'Used by the staff kit table in Checklists \u2192 Packing.'),
    h('div', { class: 'row', style: 'margin:0' }, field('Shirts per person', num('shirts')), field('Polos per person', num('polos'))));
}

function lists(ctx) {
  const o = state.options;
  const simple = (title, code, key, note) => listCard(ctx, title, code, () => o[key], v => o[key].push(v), v => { o[key] = o[key].filter(x => x !== v); }, note);
  const days = raceDays().map(d => d.label);
  return h('div', {},
    intro('Options', 'Lists', 'Categories, days, statuses and every other option used across the console. Edit them here instead of in code. The values are examples: change them to what your events use.'),
    h('div', { class: 'listgrid' },
      simple('Guest category', 'GUEST_CATEGORY', 'categories'),
      simple('Preferred language', 'PREFERRED_LANGUAGE', 'languages'),
      fixedCard('Day', 'DAY', days, 'Days belong to each event. Change them in Settings \u2192 Events.'),
      simple('Ticket type', 'TICKET_TYPE', 'ticketTypes'),
      simple('Attendance status', 'ATTENDANCE_STATUS', 'guestStatus'),
      listCard(ctx, 'Experience type', 'EXPERIENCE_TYPE', () => o.expTypes.map(t => t.name), v => o.expTypes.push({ name: v, capacity: 10 }), v => { o.expTypes = o.expTypes.filter(t => t.name !== v); }, 'Capacities are on the Experiences tab.'),
      simple('Booking status', 'BOOKING_STATUS', 'bookingStatuses', 'A cancelled booking stops using a seat.'),
      fixedCard('Audience', 'AUDIENCE', audiences(), 'Same as the guest categories, plus "All staff". Edit the guest categories to change it. The Staff PDF only has "All staff" items.'),
      simple('Schedule category', 'SCHEDULE_CATEGORY', 'showCategories'),
      simple('Schedule status', 'SCHEDULE_STATUS', 'showStatuses'),
      simple('Staff organisation', 'STAFF_ORGANISATION', 'staffOrgs'),
      simple('Location purpose', 'LOCATION_PURPOSE', 'locationTypes'),
      simple('Vehicle type', 'VEHICLE_TYPE', 'vehicleTypes'),
      fixedCard('Flight direction', 'FLIGHT_DIRECTION', ['Arrival', 'Departure'], 'Fixed.'),
      simple('Flight transport', 'TRANSPORT_PROVISION', 'flightTransport', 'The first option means "we provide the transport".'),
      simple('Event status', 'EVENT_STATUS', 'eventStatuses', 'Closed means no additional work is needed.'),
      simple('Record source', 'SOURCE', 'recordSources'),
      simple('Message purpose', 'MESSAGE_PURPOSE', 'messagePurposes'),
      simple('Dietary and access tag', 'DIETARY_TAG', 'diets', 'Tags containing "allerg" are shown as red flags.'),
      simple('Delivery status', 'DELIVERY_STATUS', 'deliveryStatus'),
      simple('Packing source', 'PACKING_SOURCE', 'packingSources'),
      simple('Packing status', 'PACKING_STATUS', 'packingStatuses', '"Packed" is the status that counts an item as packed.'),
      kitCard()));
}

/* =================== INTEGRATIONS =================== */
function integrations() {
  const row = (name, status, note) => [name, h('span', { class: 'pill' + (status === 'Connected' ? ' green' : '') }, status), note];
  return h('div', {}, intro('Connections', 'Integrations', 'What the console can talk to.'),
    h('div', { class: 'card' }, h('h2', {}, 'Messaging'),
      table(['Channel', 'Status', 'Note'], [
        row('Email', 'Simulated', 'Approving a message only records it in the send log. A sending method is still to be chosen.'),
        row('WhatsApp', 'Planned', 'Listed in channels.js, turned off.')])),
    h('div', { class: 'card' }, h('h2', {}, 'Company connections of this project'),
      h('p', { class: 'mute' }, 'Available to the project but not used by this app yet. The app keeps its own data.'),
      table(['Connection', 'Status', 'Note'], [
        row('Salesforce (production)', 'Available', ''), row('Databricks', 'Available', ''), row('SharePoint', 'Available', ''), row('OneDrive', 'Available', '')])));
}

export const settingsPages = [
  { path: '', label: 'Events', render: events },
  { path: 'team', label: 'Team', render: team },
  { path: 'types', label: 'Experiences', render: typesEditor },
  { path: 'lists', label: 'Lists', render: lists },
  { path: 'integrations', label: 'Integrations', render: integrations }
];
