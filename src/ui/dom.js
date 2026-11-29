// Helpers de DOM seguros: todo texto entra como nó de texto (nunca innerHTML) -> nomes de aves não injetam HTML.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'disabled') el.disabled = !!v;
    else if (k === 'value') el.value = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function meter(label, value, { invert = false } = {}) {
  // invert: valor alto = ruim (fome/sede)
  const good = invert ? 100 - value : value;
  const color = good > 60 ? '#8fd16f' : good > 30 ? '#e2c24f' : '#e2674f';
  return h('div', { class: 'meter' },
    h('div', { class: 'meter-label' }, h('span', null, label), h('span', null, `${Math.round(good)}%`)),
    h('div', { class: 'meter-track' }, h('div', { class: 'meter-fill', style: { width: `${Math.max(2, good)}%`, background: color } })));
}

export const pct = (p) => `${(p * 100).toFixed(p * 100 >= 10 || p === 0 ? 0 : 1).replace('.', ',')}%`;

export function swatch(rgb) {
  const c = rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  return h('i', { class: 'swatch', style: { background: `rgb(${c[0]},${c[1]},${c[2]})` } });
}
