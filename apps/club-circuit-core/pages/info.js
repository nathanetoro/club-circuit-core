import { state, save, uid } from '../store.js';
import { h, field, table } from '../ui.js';
import { downloadXlsx, readXlsx } from '../xlsx.js';

export function infoSubtitle() {
  const r = state.races.find(x => x.id === state.ui.race);
  return 'Hotels, meeting points and the people to call for ' + r.name + '.';
}

// cols: k = field, l = label, alias = extra header names accepted when importing
const SECTIONS = [
  {
    key: 'locations', title: 'Locations', singular: 'location', sub: 'Hotels, meeting points and anywhere the weekend happens.',
    empty: 'No locations yet. Add the staff hotel and the first meeting point.',
    cols: [{ k: 'name', l: 'Name', req: true }, { k: 'type', l: 'Type', list: 'locationTypes' }, { k: 'address', l: 'Address' }, { k: 'notes', l: 'Notes', area: true }]
  },
  {
    key: 'contacts', title: 'Key contacts', singular: 'contact', sub: 'Circuit, hotel and partner contacts for the weekend.',
    empty: 'No key contacts yet.',
    cols: [{ k: 'name', l: 'Name', req: true }, { k: 'role', l: 'Role' }, { k: 'organisation', l: 'Organisation', alias: ['organization', 'company'] }, { k: 'phone', l: 'Phone', alias: ['mobile', 'tel'] }, { k: 'email', l: 'Email' }]
  },
  {
    key: 'emergency', title: 'Emergency contacts', singular: 'emergency contact', sub: 'Who to reach when something goes wrong.',
    empty: 'No emergency contacts yet.',
    cols: [{ k: 'name', l: 'Name', req: true }, { k: 'role', l: 'Service', alias: ['role'] }, { k: 'phone', l: 'Phone', alias: ['mobile', 'tel'] }, { k: 'notes', l: 'Notes', area: true }]
  }
];

const data = () => state.info[state.ui.race];
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function exportSection(sec) {
  const race = state.races.find(r => r.id === state.ui.race);
  const rows = [sec.cols.map(c => c.l), ...data()[sec.key].map(it => sec.cols.map(c => it[c.k] || ''))];
  downloadXlsx(slug(sec.title) + '-' + slug(race.name).slice(0, 40) + '.xlsx', sec.title, rows);
}

async function importSection(sec, file, ctx) {
  if (!/\.xlsx$/i.test(file.name)) { alert('Please choose an .xlsx file. In Excel: File \u2192 Save as \u2192 Excel Workbook (.xlsx).'); return; }
  let rows;
  try { rows = await readXlsx(file); } catch (e) { alert('Could not read the file: ' + e.message + '.'); return; }
  if (rows.length < 2) { alert('The file has no data rows. Use Export to get a template with the right columns.'); return; }
  const head = rows[0].map(x => String(x).trim().toLowerCase());
  const idx = c => head.findIndex(x => x === c.l.toLowerCase() || x === c.k || (c.alias || []).includes(x));
  const map = sec.cols.map(idx);
  if (map[0] < 0) { alert('The first row must have a "' + sec.cols[0].l + '" column. Use Export to get a template.'); return; }
  const list = data()[sec.key];
  let added = 0, skipped = 0, dupes = 0;
  rows.slice(1).forEach(r => {
    const item = { id: uid('i') };
    sec.cols.forEach((c, i) => { item[c.k] = map[i] >= 0 && r[map[i]] != null ? String(r[map[i]]).trim() : ''; });
    if (!item.name) { skipped++; return; }
    if (list.some(o => o.name.toLowerCase() === item.name.toLowerCase() && (o.phone || o.address || '') === (item.phone || item.address || ''))) { dupes++; return; }
    if (item.type && !state.options.locationTypes.includes(item.type)) state.options.locationTypes.push(item.type);
    list.push(item); added++;
  });
  save(); ctx.rerender();
  alert('Imported ' + added + ' row(s)' + (dupes ? ', ' + dupes + ' already existed' : '') + (skipped ? ', ' + skipped + ' had no name' : '') + '.');
}

function itemDialog(sec, it, ctx) {
  const isNew = !it;
  const x = it || { id: uid('i') };
  const els = sec.cols.map(c => {
    if (c.list) { const opts = [...state.options[c.list]]; if (x[c.k] && !opts.includes(x[c.k])) opts.push(x[c.k]); return h('select', {}, h('option', { value: '' }, 'No type'), opts.map(o => h('option', { value: o, selected: o === x[c.k] }, o))); }
    if (c.area) return h('textarea', { rows: 3 }, x[c.k] || '');
    return h('input', { value: x[c.k] || '', type: c.k === 'email' ? 'email' : 'text' });
  });
  const dlg = h('dialog', { class: 'dlg dlg2', 'aria-label': (isNew ? 'Add ' : 'Edit ') + sec.singular });
  dlg.append(h('form', { onsubmit: e => e.preventDefault() },
    h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7'),
    h('h2', { style: 'font-size:24px;margin:0 0 6px' }, (isNew ? 'Add ' : 'Edit ') + sec.singular),
    h('p', { class: 'mute', style: 'margin:0 0 18px' }, sec.sub),
    h('div', { class: 'stack' }, sec.cols.map((c, i) => h('label', {}, c.l, els[i]))),
    h('div', { class: 'dlg-foot' },
      isNew ? null : h('button', { type: 'button', class: 'danger linkbtn', style: 'margin-right:auto', onclick: () => { if (confirm('Delete ' + x.name + '?')) { data()[sec.key] = data()[sec.key].filter(y => y !== it); save(); dlg.close(); ctx.rerender(); } } }, 'Delete'),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', {
        class: 'primary', type: 'button', onclick: () => {
          sec.cols.forEach((c, i) => { x[c.k] = els[i].value.trim(); });
          if (!x.name) { alert('Name is required.'); return; }
          if (isNew) data()[sec.key].push(x);
          save(); dlg.close(); ctx.rerender();
        }
      }, isNew ? 'Add' : 'Save'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  els[0].focus();
}

function block(ctx, sec) {
  const list = data()[sec.key];
  const file = h('input', { type: 'file', accept: '.xlsx', style: 'display:none', 'aria-label': 'Import ' + sec.title, onchange: e => { if (e.target.files[0]) importSection(sec, e.target.files[0], ctx); e.target.value = ''; } });
  return h('section', { class: 'card', style: 'padding:24px', 'aria-label': sec.title },
    h('div', { class: 'toolbar' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, sec.title), h('div', { class: 'mute' }, sec.sub)),
      h('div', { class: 'row', style: 'margin:0' },
        h('span', { class: 'noprint' }, h('button', { class: 'linkbtn', title: 'Download as Excel (also a template when empty)', onclick: () => exportSection(sec) }, '\u2193 Excel')),
        h('button', { class: 'linkbtn', onclick: () => file.click() }, '\u2191 Import'), file,
        h('button', { class: 'linkbtn', onclick: () => itemDialog(sec, null, ctx) }, '+ Add'))),
    list.length ? table([...sec.cols.map(c => c.l), ''], list.map(it => [
      ...sec.cols.map((c, i) => c.k === 'phone' && it.phone ? h('a', { href: 'tel:' + it.phone.replace(/\s/g, '') }, it.phone) : i === 0 ? h('strong', {}, it.name) : (it[c.k] || '')),
      h('button', { onclick: () => itemDialog(sec, it, ctx) }, 'Edit')])) : h('p', { class: 'mute', style: 'margin:22px 0 8px' }, sec.empty));
}

export function infoPage(ctx) {
  return h('div', {}, SECTIONS.map(s => block(ctx, s)));
}
