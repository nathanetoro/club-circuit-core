export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const closeX = dlg => h('button', { class: 'xbtn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '\u00d7');
export function openDialog(dlg) {
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

export function field(label, input) {
  return h('label', {}, label, input);
}

export function table(heads, rows) {
  if (!rows.length) return h('p', { class: 'mute' }, 'Nothing here yet.');
  return h('div', { class: 'tablewrap' }, h('table', {},
    h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))),
    h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));
}

export function bar(used, cap) {
  const pct = cap ? Math.min(100, Math.round(used / cap * 100)) : 0;
  const b = h('div', { class: 'bar' + (used >= cap ? ' full' : ''), role: 'img', 'aria-label': used + ' of ' + cap + ' seats' }, h('i', { style: 'width:' + pct + '%' }));
  return b;
}

export const toMin = t => { const [a, b] = (t || '00:00').split(':').map(Number); return a * 60 + b; };
