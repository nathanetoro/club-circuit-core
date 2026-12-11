import { state, save, seatsUsed, guestById, uid, raceGuests, raceExps, raceDays, attending, isIn, slotTitle, showOwners, scope } from '../store.js';
import { h, table, toMin } from '../ui.js';
import { mapsUrl, coordText } from '../eventdialog.js';
import { dayState, nowMin, hhmm, isLate, fmtDate, daysToGo, ymd } from '../clock.js';

const byTime = (a, b) => a.start.localeCompare(b.start);

function collect(day) {
  const race = state.ui.race;
  const guests = attending(day.id);
  return {
    guests,
    exps: raceExps().filter(e => e.day === day.id).sort(byTime),
    runs: state.transport.runs.filter(r => r.race === race && r.day === day.id).sort(byTime),
    show: state.show.filter(s => s.race === race && s.day === day.id && (!scope.host || s.audience === 'All staff')).sort(byTime),
    tasks: state.lists.tasks.filter(t => t.race === race && t.day === day.id && !t.done),
    queued: state.messages.queue.filter(q => q.race === race && q.status !== 'approved' && (q.dueMs ? ymd(q.dueMs) === day.date : q.key.endsWith('|' + day.id)))
  };
}

function flagsFor(d, day) {
  const out = [];
  d.guests.filter(g => isLate(g, day)).forEach(g => out.push({ level: 'red', text: g.name + ' (due ' + g.time + (g.flight ? ', ' + g.flight : '') + ') has not checked in.' }));
  d.exps.filter(e => seatsUsed(e) > e.capacity).forEach(e => out.push({ level: 'red', text: slotTitle(e) + ' is overbooked (' + seatsUsed(e) + '/' + e.capacity + ').' }));
  d.runs.filter(r => !r.vehicleId).forEach(r => out.push({ level: 'warn', text: 'Run ' + r.start + ' ' + r.pickup + ' \u2192 ' + r.dropoff + ' has no vehicle.' }));
  d.guests.filter(g => /allerg/i.test(g.diet)).forEach(g => out.push({ level: 'warn', text: 'Allergy: ' + g.name + ' (' + g.diet + ').' }));
  return out;
}

function windowItems(d, day) {
  const items = [
    ...d.exps.map(e => ({ t: e.start, what: slotTitle(e), detail: 'Experience \u00b7 ' + seatsUsed(e) + '/' + e.capacity + ' seats' })),
    ...d.runs.map(r => ({ t: r.start, what: r.pickup + ' \u2192 ' + r.dropoff, detail: 'Transport run' })),
    ...d.show.map(s => ({ t: s.start, what: s.title, detail: 'Run of show' + (showOwners(s) ? ' \u00b7 ' + showOwners(s) : '') })),
    ...d.guests.filter(g => g.time && g.day === day.id && !isIn(g, day.id)).map(g => ({ t: g.time, what: 'Arrival: ' + g.name, detail: (g.flight || '') + ' \u00b7 ' + g.pax + ' pax' }))
  ];
  const live = dayState(day) === 'today';
  const start = live ? nowMin() : (items.length ? Math.min(...items.map(i => toMin(i.t))) : 0);
  const inWin = items.filter(i => toMin(i.t) >= start && toMin(i.t) < start + 60).sort((a, b) => a.t.localeCompare(b.t));
  return { live, start, inWin };
}

function printSummary(race, day, d, flags) {
  const dietary = {};
  d.guests.forEach(g => { dietary[g.diet] = (dietary[g.diet] || 0) + g.pax; });
  return h('div', { class: 'print-only' },
    h('h1', {}, race.name + ' \u2013 daily summary'),
    h('p', {}, day.label + ' ' + day.date + (race.venue ? ' \u00b7 ' + race.venue : '')),
    h('div', { class: 'card' }, h('h2', {}, 'Red flags'), flags.length ? flags.map(f => h('div', { class: 'flag' + (f.level === 'warn' ? ' warn' : '') }, f.text)) : h('p', {}, 'None.')),
    h('div', { class: 'card' }, h('h2', {}, 'Arrivals (' + d.guests.length + ')'), table(['Time', 'Guest', 'Company', 'Pax', 'Flight', 'Dietary', 'Checked in'], [...d.guests].sort((a, b) => a.time.localeCompare(b.time)).map(g => [g.time, g.name, g.company, g.pax, g.flight, g.diet, isIn(g, day.id) ? 'Yes' : 'No']))),
    h('div', { class: 'card' }, h('h2', {}, 'Dietary summary'), table(['Requirement', 'Pax'], Object.entries(dietary))),
    h('div', { class: 'card' }, h('h2', {}, 'Experiences'), table(['Time', 'Experience', 'Booked'], d.exps.map(e => [e.start + '\u2013' + e.end, e.type, seatsUsed(e) + '/' + e.capacity]))),
    h('div', { class: 'card' }, h('h2', {}, 'Transport runs'), table(['Time', 'Route', 'Guests'], d.runs.map(r => [r.start + (r.end ? '\u2013' + r.end : ''), r.pickup + ' \u2192 ' + r.dropoff, r.guestIds.map(id => (guestById(id) || {}).name).filter(Boolean).join(', ')]))),
    h('div', { class: 'card' }, h('h2', {}, 'Run of show'), table(['Time', 'Item', 'Owner'], d.show.map(s => [s.start + '\u2013' + s.end, s.title, showOwners(s)]))));
}

function reportText(race, day, d, flags) {
  const L = [];
  L.push(race.name + ' - daily summary', day.label + ' ' + day.date + (race.venue ? ' - ' + race.venue : ''), '');
  L.push('RED FLAGS (' + flags.length + ')');
  (flags.length ? flags.map(f => '- ' + f.text) : ['- None']).forEach(x => L.push(x));
  L.push('', 'AT A GLANCE', 'Guests expected: ' + d.guests.length, 'Checked in: ' + d.guests.filter(g => isIn(g, day.id)).length,
    'Runs planned: ' + d.runs.length, 'Tasks outstanding: ' + d.tasks.length, '', 'ARRIVALS');
  [...d.guests].sort((a, b) => a.time.localeCompare(b.time)).forEach(g => L.push(g.time + ' ' + g.name + ' (' + g.pax + ' pax' + (g.flight ? ', ' + g.flight : '') + ')' + (g.diet && g.diet !== 'None' ? ' - ' + g.diet : '')));
  L.push('', 'EXPERIENCES');
  d.exps.forEach(e => L.push(e.start + '-' + e.end + ' ' + e.type + ' (' + seatsUsed(e) + '/' + e.capacity + ')'));
  L.push('', 'TRANSPORT RUNS');
  d.runs.forEach(r => L.push(r.start + (r.end ? '-' + r.end : '') + ' ' + r.pickup + ' -> ' + r.dropoff));
  L.push('', 'RUN OF SHOW');
  d.show.forEach(s => L.push(s.start + '-' + s.end + ' ' + s.title + (showOwners(s) ? ' (' + showOwners(s) + ')' : '')));
  return L.join('\n');
}

function emailDialog(race, day, d, flags) {
  const to = h('input', { type: 'text', required: true, placeholder: 'name@company.com, other@company.com', style: 'width:100%' });
  const subject = h('input', { value: race.name + ' - daily summary, ' + day.label, style: 'width:100%' });
  const note = h('textarea', { rows: 3, style: 'width:100%', placeholder: 'Optional message above the report' });
  const dlg = h('dialog', { class: 'dlg', 'aria-label': 'Email the daily summary' });
  const recipients = () => to.value.split(/[;,]/).map(x => x.trim()).filter(Boolean);
  const body = () => (note.value.trim() ? note.value.trim() + '\n\n' : '') + reportText(race, day, d, flags);
  const valid = () => {
    const r = recipients();
    if (!r.length || r.some(x => !/^\S+@\S+\.\S+$/.test(x))) { alert('Enter one or more valid email addresses, separated by commas.'); return null; }
    return r;
  };
  const form = h('form', { method: 'dialog', onsubmit: e => e.preventDefault() },
    h('h2', {}, 'Email the daily summary'),
    h('p', { class: 'mute' }, race.name + ' \u00b7 ' + day.label),
    h('div', { class: 'row' }, h('label', { style: 'flex:1' }, 'To', to)),
    h('div', { class: 'row' }, h('label', { style: 'flex:1' }, 'Subject', subject)),
    h('div', { class: 'row' }, h('label', { style: 'flex:1' }, 'Note', note)),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'primary', onclick: () => {
        const r = valid(); if (!r) return;
        r.forEach(addr => state.messages.queue.push({ id: uid('q'), race: state.ui.race, key: 'report|' + uid('') + '|' + day.id, channel: 'email', guestId: '', guestName: '(daily summary)', to: addr, subject: subject.value.trim(), body: body(), ruleName: 'Daily summary' }));
        save(); dlg.close(); location.hash = '#/messages/queue';
      } }, 'Add to send queue'),
      h('button', { type: 'button', onclick: () => {
        const r = valid(); if (!r) return;
        let b = body();
        while (encodeURIComponent(b).length > 1700) b = b.slice(0, Math.floor(b.length * 0.9));
        if (b !== body()) b += '\n[Shortened. Use the PDF for the full report.]';
        location.href = 'mailto:' + r.map(encodeURIComponent).join(',') + '?subject=' + encodeURIComponent(subject.value) + '&body=' + encodeURIComponent(b);
        dlg.close();
      } }, 'Open in my email app'),
      h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel')),
    h('p', { class: 'mute' }, '"Add to send queue" waits for approval; sending from the app is still simulated. "Open in my email app" uses your own email program and shortens long reports.'));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

export function dashboard(ctx) {
  const race = state.races.find(r => r.id === state.ui.race);
  const days = raceDays();
  const day = days.find(x => x.id === state.ui.day) || days[0];
  const d = collect(day);
  const flags = flagsFor(d, day);
  const win = windowItems(d, day);
  const noShows = d.guests.filter(g => isLate(g, day)).length;
  const tile = (n, label) => h('div', { class: 'tile' }, h('div', { class: 'num' }, n), h('div', { class: 'lbl' }, label));

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'eyebrow' }, 'Weekend overview'),
    h('h2', {}, race.name),
    h('div', { class: 'meta' },
      race.venue ? h('span', {}, '\u2316 ' + race.venue) : null,
      race.lat != null ? h('a', { href: mapsUrl(race), target: '_blank', rel: 'noopener', title: coordText(race) }, 'Open in Google Maps') : null,
      race.start ? h('span', {}, fmtDate(race.start) + ' \u2013 ' + fmtDate(race.end) + ' ' + race.end.slice(0, 4)) : null,
      race.start ? h('span', { class: 'badge' }, daysToGo(race)) : null),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: () => window.print() }, '\u2193 Daily summary'),
      h('button', { onclick: () => emailDialog(race, day, d, flags) }, '\u2709 Email report')),
    h('div', { class: 'daypills', role: 'group', 'aria-label': 'Day' },
      days.map(x => h('button', { 'aria-pressed': x.id === day.id ? 'true' : 'false', onclick: () => { state.ui.day = x.id; save(); ctx.rerender(); } }, x.label, h('small', {}, fmtDate(x.date))))));

  const glance = [
    h('div', { class: 'sectionhead' }, h('h2', {}, 'Today at a glance'), h('span', {}, day.label)),
    h('div', { class: 'tiles' },
      tile(d.guests.length, 'Guests expected'),
      tile(d.guests.filter(g => isIn(g, day.id)).length, 'Checked in'),
      tile(noShows, 'No-shows'),
      tile(d.exps.filter(e => seatsUsed(e) < e.capacity).length, 'Experiences with places'),
      tile(d.runs.length, 'Runs planned'),
      tile(d.queued.length, 'Messages awaiting approval'),
      tile(d.tasks.length, 'Tasks outstanding'))
  ];

  const next = h('div', { class: 'card' },
    h('div', { class: 'head' }, h('h3', {}, 'Next 60 minutes'), h('span', { class: 'tag' }, win.live ? 'Live' : 'Preview \u00b7 ' + day.label)),
    h('div', { class: 'sub' }, win.live ? 'From ' + hhmm(win.start) + ' to ' + hhmm(win.start + 60) + '.' : 'Not today, so this shows the first hour of ' + day.label + ' (from ' + hhmm(win.start) + ').'),
    win.inWin.length ? win.inWin.map(i => h('div', { class: 'item' }, h('b', {}, i.t), h('div', {}, h('div', {}, i.what), h('div', { class: 'mute' }, i.detail)))) : h('p', { class: 'mute' }, 'Nothing scheduled in this window.'));

  const red = h('div', { class: 'card' },
    h('div', { class: 'head' }, h('h3', {}, 'Red flags'), h('span', { class: 'tag' }, flags.length + ' open')),
    h('div', { class: 'sub' }, ''),
    flags.length ? flags.map(f => h('div', { class: 'flag' + (f.level === 'warn' ? ' warn' : '') }, f.text)) : h('p', { class: 'mute' }, 'Nothing needs attention right now.'));

  return h('div', {},
    h('div', { class: 'screen-only' }, hero, glance, h('div', { class: 'two' }, next, red)),
    printSummary(race, day, d, flags));
}
