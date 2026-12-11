import { state, init, save, resetData, raceDays, setRace, scope, sync } from './store.js';
import { h } from './ui.js';
import { dashboard } from './pages/dashboard.js';
import { guestPages } from './pages/guests.js';
import { experiencePages } from './pages/experiences.js';
import { runOfShowPages, runOfShowSubtitle } from './pages/runofshow.js';
import { checklistPages } from './pages/checklists.js';
import { transportPages } from './pages/transport.js';
import { loadUser, role, whoBadge, applyRole, myRecord, visibleRaces, isPreview } from './auth.js';
import { settingsPages } from './pages/settings.js';
import { eventDialog } from './eventdialog.js';
import { messagePages } from './pages/messages.js';
import { infoPage, infoSubtitle } from './pages/info.js';
import { comingNext } from './pages/placeholder.js';

const soon = (title, items) => items.map(([path, label]) => ({ path, label, render: () => comingNext(title + ' · ' + label) }));

const sections = [
  { key: 'dashboard', title: 'Dashboard', pages: [{ path: '', label: 'Overview', render: dashboard }] },
  { key: 'guests', title: 'Guests', pages: guestPages, header: { eyebrow: 'Guest list', title: 'Guests', subtitle: 'Everyone on the weekend with their host, attendance, pass numbers, dietary needs and check-in.' } },
  { key: 'experiences', title: 'Experiences', pages: experiencePages, header: { eyebrow: 'Garage tours and more', title: 'Experiences', subtitle: 'Slots by day with a named lead, a hard capacity and the guests booked into each one.' } },
  { key: 'transport', title: 'Transport', pages: transportPages, header: { eyebrow: 'Cars, runs and flights', title: 'Transport', subtitle: 'Vehicles, every run of the weekend with its passengers, and the flights we meet.' } },
  { key: 'runofshow', title: 'Run of show', pages: runOfShowPages, header: { eyebrow: 'Minute by minute', title: 'Run of show', subtitle: runOfShowSubtitle } },
  { key: 'info', title: 'Key information', pages: [{ path: '', label: 'Reference', render: infoPage }], header: { eyebrow: 'Reference', title: 'Key information', subtitle: infoSubtitle } },
  { key: 'checklists', title: 'Checklists', pages: checklistPages, header: { eyebrow: 'Nothing forgotten', title: 'Checklists', subtitle: 'Pre-weekend tasks by day, packing, accreditation and deliveries, tracked for the selected event.' } },
  { key: 'messages', title: 'Messages', pages: messagePages, header: { eyebrow: 'Guest messaging', title: 'Messages', subtitle: 'Templates, the rules that decide when they go out, and a queue that only sends once a person approves it.' } },
  { key: 'settings', title: 'Settings', pages: settingsPages, header: { eyebrow: 'Configure', title: 'Settings', subtitle: 'Events, team access and the option lists the weekend runs on.' } }
];

function parse() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  const section = sections.find(s => s.key === parts[0]) || sections[0];
  const rest = parts.slice(1);
  const page = section.pages.find(p => p.path === rest[0]) || section.pages.find(p => p.path === (rest[0] || '')) || section.pages[0];
  return { section, page, rest };
}

const main = document.getElementById('main');

// Shared data: a small badge says whether your changes are saved for everyone.
const badge = h('span', { class: 'mute', role: 'status', style: 'font-size:12px' });
function paintBadge() {
  const s = sync.status;
  badge.textContent = s === 'saved' ? '\u2713 Saved for everyone' : s === 'saving' ? 'Saving\u2026' : s === 'error' ? '\u26a0 Not saved: ' + sync.detail : s === 'readonly' ? 'Read-only: ' + sync.detail : '';
  badge.style.color = s === 'error' || s === 'readonly' ? 'var(--bad)' : '';
}
sync.onStatus = paintBadge;

// Other people's changes arrive while you work: redraw, but never under your cursor.
let pendingRender = false;
sync.onChange = () => {
  const a = document.activeElement;
  if (a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { pendingRender = true; return; }
  render();
};
document.addEventListener('focusout', () => {
  if (!pendingRender) return;
  setTimeout(() => { const a = document.activeElement; if (!(a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { pendingRender = false; render(); } }, 60);
});

function showLoadError(e) {
  main.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Could not load the shared data'), h('p', {}, e.message || String(e)),
    h('p', { class: 'mute' }, 'Nothing is shown rather than data that may be wrong.'), h('button', { class: 'primary', onclick: () => location.reload() }, 'Try again')));
}

export function rerender() { render(); }

function render() {
  const { section, page, rest } = parse();
  // Who is looking decides what they may see: a Host only sees their own guests.
  { const vr = visibleRaces(); if (!vr.some(r => r.id === state.ui.race) && vr[0]) setRace(vr[0].id); }
  scope.host = role() === 'host';
  scope.hostId = myRecord() ? myRecord().id : null;
  const nav = document.getElementById('nav');
  nav.replaceChildren(...sections.map(s => h('a', { href: '#/' + s.key, 'aria-current': s.key === section.key ? 'true' : 'false' }, s.title)));

  const top = document.getElementById('top');
  top.replaceChildren(
    h('h1', {}, section.title),
    h('div', { class: 'row', style: 'margin:0' },
      isPreview() ? null : badge,
      whoBadge(render),
      h('label', {}, 'Race',
        h('select', { onchange: e => { if (e.target.value === '__new') { eventDialog(render); return; } setRace(e.target.value); save(); render(); } },
          visibleRaces().map(r => h('option', { value: r.id, selected: r.id === state.ui.race }, r.name)),
          (role() === 'admin' || role() === 'ops') ? h('option', { value: '__new' }, '+ Add event…') : null)),
      (section.key === 'dashboard' || section.key === 'guests' || section.key === 'experiences' || section.key === 'transport' || section.key === 'runofshow' || section.key === 'checklists' || section.key === 'settings' || section.key === 'messages') ? null : h('label', {}, 'Day',
        h('select', { onchange: e => { state.ui.day = e.target.value; save(); render(); } },
          raceDays().map(d => h('option', { value: d.id, selected: d.id === state.ui.day }, d.label + ' ' + d.date.slice(5))))),
      role() !== 'admin' ? null : h('button', { onclick: async () => { const ok = isPreview() ? confirm('Reset all data to the sample data?') : (prompt('This deletes ALL shared data for EVERYONE. Type DELETE to confirm.') || '').trim() === 'DELETE'; if (ok) { await resetData(); render(); } } }, isPreview() ? 'Reset sample data' : 'Reset all data')));

  const kids = [];
  { const cur = state.races.find(r => r.id === state.ui.race); if (cur && cur.status === 'Closed') kids.push(h('div', { class: 'flag warn noprint', role: 'status' }, 'This event is closed: no additional work is needed.')); }
  if (section.header) kids.push(h('div', { class: 'pagehead noprint' }, h('div', { class: 'eyebrow' }, section.header.eyebrow), h('h1', {}, section.header.title), h('p', { class: 'mute' }, typeof section.header.subtitle === 'function' ? section.header.subtitle() : section.header.subtitle)));
  if (section.pages.filter(p => !p.hidden).length > 1) {
    kids.push(h('nav', { class: 'tabs', 'aria-label': section.title + ' pages' },
      section.pages.filter(p => !p.hidden).map(p => h('a', { href: '#/' + section.key + (p.path ? '/' + p.path : ''), 'aria-current': p === page ? 'true' : 'false' }, p.label))));
  }
  kids.push(page.render({ rest: page.path ? rest.slice(1) : rest, rerender: render }));
  main.replaceChildren(...kids);
  applyRole(main, section.key, page.path);
}

window.addEventListener('hashchange', () => { render(); main.focus(); });
paintBadge();
init().then(loadUser).then(render).catch(showLoadError);
