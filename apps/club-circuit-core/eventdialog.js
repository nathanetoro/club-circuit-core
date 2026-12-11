import { h } from './ui.js';
import { state, newRace, save } from './store.js';
import { todayStr } from './clock.js';
import { currentEmail } from './auth.js';

const DAY = 864e5;
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * DAY));

// All dates from a to b (inclusive), at most 60.
export function dateRange(a, b) {
  const out = [];
  if (!a || !b || a > b) return out;
  for (let t = Date.parse(a + 'T00:00:00Z'), e = Date.parse(b + 'T00:00:00Z'); t <= e && out.length < 60; t += DAY) out.push(iso(new Date(t)));
  return out;
}

// Accepts "-37.8497, 144.968", "-37.8497 144.968" or a Google Maps link with @lat,lng.
// Returns {lat,lng}, null when empty, undefined when it cannot be understood.
export function parseCoords(s) {
  s = (s || '').trim();
  if (!s) return null;
  const m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) || s.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) > 90 || Math.abs(lng) > 180 ? undefined : { lat, lng };
}
export const coordText = r => (r.lat == null || r.lng == null ? '' : r.lat + ', ' + r.lng);
export const mapsUrl = r => 'https://www.google.com/maps?q=' + r.lat + ',' + r.lng;

export const fmtDay = d => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });

// New event (no race given) or edit an event (race given).
export function eventDialog(done, race) {
  const isNew = !race;
  const today = todayStr();
  const x = race || { name: '', venue: '', start: today, end: addDays(today, 2), status: state.options.eventStatuses[0] || 'Planning', externalId: '', lat: null, lng: null };
  const name = h('input', { required: true, value: x.name, style: 'width:100%' });
  const venue = h('input', { value: x.venue || '', style: 'width:100%' });
  const ws = h('input', { type: 'date', value: x.start });
  const we = h('input', { type: 'date', value: x.end });
  const statuses = [...state.options.eventStatuses]; if (x.status && !statuses.includes(x.status)) statuses.push(x.status);
  const status = h('select', {}, statuses.map(s => h('option', { value: s, selected: s === x.status }, s)));
  const ext = h('input', { value: x.externalId || '', placeholder: 'ID in the other system' });
  const coords = h('input', { value: coordText(x), placeholder: '-37.8497, 144.9680', style: 'width:100%' });
  const from = h('input', { type: 'date', value: x.start });
  const to = h('input', { type: 'date', value: x.end });
  const list = h('div', { class: 'checks' });
  let boxes = [];

  const redraw = () => {
    const off = new Set(boxes.filter(b => !b.el.checked).map(b => b.d));
    boxes = dateRange(from.value, to.value).map(d => ({ d, el: h('input', { type: 'checkbox', checked: !off.has(d) }) }));
    list.replaceChildren(...boxes.map(b => h('label', { style: 'flex-direction:row;align-items:center;gap:6px;text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink)' }, b.el, fmtDay(b.d))));
  };
  if (isNew) {
    ws.addEventListener('change', () => { if (ws.value && (!from.value || from.value > ws.value)) from.value = ws.value; redraw(); });
    we.addEventListener('change', () => { if (we.value && (!to.value || to.value < we.value)) to.value = we.value; redraw(); });
    from.addEventListener('change', redraw);
    to.addEventListener('change', redraw);
    redraw();
  }

  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': isNew ? 'New event' : 'Edit event' });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() },
    h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7'),
    h('h2', { style: 'font-size:24px;margin:0 0 18px' }, isNew ? 'New event' : 'Edit event'),
    h('div', { class: 'stack' },
      h('div', { class: 'two-col' }, h('label', {}, 'Event name', name), h('label', {}, 'Circuit', venue)),
      h('div', { class: 'two-col' }, h('label', {}, 'Start date', ws), h('label', {}, 'End date', we)),
      h('div', { class: 'two-col' }, h('label', {}, 'Status', status), h('label', {}, 'External ID', ext)),
      h('label', {}, 'Venue coordinates (optional)', coords, h('span', { class: 'hint' }, 'Latitude, longitude. In Google Maps, right-click the venue and click the numbers to copy them.')),
      isNew ? h('fieldset', {}, h('legend', {}, 'Days in the app'),
        h('p', { class: 'mute', style: 'text-transform:none;letter-spacing:0;font-size:13px' }, 'Set an earlier "From" date to add preparation days before the weekend. Untick any day you do not need.'),
        h('div', { class: 'two-col' }, h('label', {}, 'From', from), h('label', {}, 'To', to)), list) : null),
    h('div', { class: 'dlg-foot' },
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim()) { alert('Event name is required.'); return; }
          if (!ws.value || !we.value || ws.value > we.value) { alert('Check the start and end dates.'); return; }
          const pc = parseCoords(coords.value);
          if (pc === undefined) { alert('Coordinates not understood. Use: latitude, longitude (for example -37.8497, 144.9680).'); return; }
          const vals = { name: name.value.trim(), venue: venue.value.trim(), lat: pc ? pc.lat : null, lng: pc ? pc.lng : null, start: ws.value, end: we.value, status: status.value, externalId: ext.value.trim() };
          if (isNew) {
            const dates = boxes.filter(b => b.el.checked).map(b => b.d);
            if (!dates.length) { alert('Pick at least one day.'); return; }
            newRace({ ...vals, dates, creatorEmail: currentEmail() });
          } else {
            Object.assign(race, vals);
          }
          save(); dlg.close(); done();
        }
      }, 'Save'))));
  dlg.addEventListener('close', () => { dlg.remove(); done(); });
  document.body.append(dlg);
  dlg.showModal();
  name.focus();
}
