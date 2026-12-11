import { state, save } from './store.js';
import { h } from './ui.js';

// IMPORTANT: roles here only change what the page shows. Data lives in each person's
// browser, so this is NOT real security. See the note on Settings > Team.
// Roles: Admin (everything), Ops (edits the events they are assigned to),
// Host (sees only their own guests and all-staff schedule items), Viewer (read only).

export const isPreview = () => !!(window.vibeops && window.vibeops.preview);
export const auth = { email: '', failed: false };

export async function loadUser() {
  if (isPreview()) return;
  try {
    const r = await fetch('/.auth/me');
    const j = await r.json();
    const p = Array.isArray(j) ? j[0] : j;
    const claims = (p && p.user_claims) || [];
    const find = t => (claims.find(c => c.typ === t) || {}).val;
    auth.email = (p && p.user_id) || find('preferred_username') || find('email') || '';
    if (!auth.email) auth.failed = true;
  } catch (e) {
    auth.failed = true;
  }
}

export function currentEmail() { return isPreview() ? (state.ui.as || '') : auth.email; }

// The person's record for the selected event; an Admin of any event is an Admin everywhere.
export function myRecord() {
  const email = currentEmail().toLowerCase();
  if (!email) return null;
  const here = state.team.find(t => t.race === state.ui.race && t.email.toLowerCase() === email);
  return here || state.team.find(t => t.email.toLowerCase() === email && t.role === 'Admin') || null;
}

export function role() {
  if (isPreview() && !state.ui.as) return 'admin';
  const m = myRecord();
  return m ? m.role.toLowerCase() : 'viewer';
}

// Admins and people without a record see every event; others see the events they are assigned to.
export function visibleRaces() {
  const email = currentEmail().toLowerCase();
  if (role() === 'admin' || !email) return state.races;
  const mine = state.team.filter(t => t.email.toLowerCase() === email).map(t => t.race);
  return mine.length ? state.races.filter(r => mine.includes(r.id)) : state.races;
}

export function whoBadge(rerender) {
  if (isPreview()) {
    const seen = new Set();
    const people = state.team.filter(t => { const k = t.email.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    return h('label', {}, 'Preview as',
      h('select', { onchange: e => { state.ui.as = e.target.value; save(); rerender(); } },
        h('option', { value: '' }, 'Admin (no login)'),
        people.map(t => h('option', { value: t.email, selected: t.email === state.ui.as }, t.name + ' (' + t.role + ')'))));
  }
  return h('span', { class: 'mute' }, (auth.email || 'Unknown user') + ' \u00b7 ' + role());
}

export function applyRole(root, sectionKey, pagePath) {
  const r = role();
  if (r === 'admin') return;
  const opsEvents = r === 'ops' && sectionKey === 'settings' && pagePath === '';
  const lock = r === 'viewer' || r === 'host' || (sectionKey === 'settings' && !opsEvents);
  if (!lock) return;
  // Read-only people can still look around: filters, search, day and tab buttons, downloads and printing.
  const KEEP = '.tabs, .daypills, .filters, .chip, input[type=search], [data-ro-ok], [aria-label$="filter"]';
  root.querySelectorAll('button,input,select,textarea').forEach(el => {
    if (el.matches(KEEP) || el.closest('.tabs, .daypills, .filters')) return;
    if (el.tagName === 'BUTTON' && /^(\u2193|Export)/.test(el.textContent.trim())) return;
    el.disabled = true;
  });
  const text = r === 'viewer' ? 'Read-only: your role is Viewer.' + (auth.failed ? ' Your sign-in could not be read.' : '')
    : r === 'host' ? 'Read-only: as a Host you see your own guests and the all-staff schedule.'
      : 'Only Admins can change this page.';
  root.prepend(h('div', { class: 'flag warn', role: 'status' }, text));
}
