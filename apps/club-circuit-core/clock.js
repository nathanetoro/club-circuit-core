import { toMin } from './ui.js';

const pad = n => String(n).padStart(2, '0');
export const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
export const ymd = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
export const hhmm = m => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);

export function dayState(day) {
  const t = todayStr();
  return day.date === t ? 'today' : day.date < t ? 'past' : 'future';
}

// A guest is late when not checked in and the due time has passed (always, if the day is over).
export function isLate(g, day) {
  if (g.checkins && g.checkins[day.id]) return false;
  const s = dayState(day);
  if (s === 'past') return true;
  if (s === 'future') return false;
  return !!g.time && g.day === day.id && toMin(g.time) < nowMin();
}

export const fmtDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

export function daysToGo(race) {
  if (!race.start) return '';
  const t = todayStr();
  if (t > race.end) return 'FINISHED';
  if (t >= race.start) return 'IN PROGRESS';
  const n = Math.ceil((Date.parse(race.start + 'T00:00:00') - Date.now()) / 864e5);
  return n + ' DAY' + (n === 1 ? '' : 'S') + ' TO GO';
}
