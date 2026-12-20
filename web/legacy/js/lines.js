// Gráfico de líneas para análisis: ejes con título, franjas, etiquetas al final,
// resaltado de la serie más cercana al puntero y cursor sincronizable.
import { esc } from './ui.js';

const niceStep = (span, ticks) => {
  const raw = span / ticks || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
};

/** Separa etiquetas que se pisarían. */
function spread(ys, gap, max) {
  const items = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < items.length; k++) if (items[k].y - items[k - 1].y < gap) items[k].y = items[k - 1].y + gap;
  const over = items.length ? items[items.length - 1].y - max : 0;
  if (over > 0) items.forEach((it) => { it.y -= over; });
  const out = [];
  items.forEach((it) => { out[it.i] = it.y; });
  return out;
}

/**
 * series: [{ name, color, dash, width, opacity, label, points: [[x, y, marcado], …] }]
 * bands:  [{ from, to, label }]
 * Devuelve { setCursor(x | null) } para sincronizar varios gráficos.
 */
export function lineChart(el, {
  series, height = 340, xFmt = (v) => v, yFmt = (v) => v, tipFmt = yFmt, invertY = false, yMin, yMax,
  markers = true, integerX = false, label, yTitle = '', xTitle = '', endLabels = false, bands = [], onHover,
}) {
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) { el.innerHTML = '<div class="empty">No hay datos para mostrar. Marca algún piloto en la lista.</div>'; return { setCursor() {} }; }
  // se dibuja al ancho real para que el texto no encoja
  const W = Math.max(520, Math.round(el.clientWidth) || 960);
  const H = height;
  const M = { l: 72, r: endLabels ? 128 : 16, t: yTitle ? 28 : 12, b: xTitle ? 44 : 28 };
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs, x0 + 1);
  let y0 = yMin ?? Math.min(...ys); let y1 = yMax ?? Math.max(...ys);
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  if (yMin === undefined && !invertY) { const pad = (y1 - y0) * 0.06; y0 -= pad; y1 += pad; }
  const iw = W - M.l - M.r; const ih = H - M.t - M.b;
  const X = (v) => M.l + ((v - x0) / (x1 - x0)) * iw;
  const Y = (v) => M.t + (invertY ? (v - y0) / (y1 - y0) : 1 - (v - y0) / (y1 - y0)) * ih;

  const ticks = (a, b, n, int) => {
    const step = int ? Math.max(1, Math.ceil((b - a) / n)) : niceStep(b - a, n);
    const out = [];
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  };
  const yTicks = ticks(y0, y1, invertY && integerX ? 10 : 6, false).filter((v) => !(invertY && integerX) || Number.isInteger(v));
  const grid = yTicks.map((v) => `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${M.l - 8}" y="${Y(v) + 4}" class="ax" text-anchor="end">${esc(yFmt(v))}</text>`).join('');
  const xAxis = ticks(x0, x1, 12, integerX).map((v) => `<text x="${X(v)}" y="${H - M.b + 18}" class="ax" text-anchor="middle">${esc(xFmt(v))}</text>`).join('');
  const bandRects = bands.map((b) => {
    const a = X(Math.max(x0, b.from - (integerX ? 0.5 : 0))); const z = X(Math.min(x1, b.to + (integerX ? 0.5 : 0)));
    return `<rect class="band" x="${a}" y="${M.t}" width="${Math.max(2, z - a)}" height="${ih}"/><text class="band-label" x="${a + 4}" y="${M.t + 12}">${esc(b.label)}</text>`;
  }).join('');

  const lines = series.map((s, i) => {
    const d = s.points.map((p, k) => `${k ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
    const dots = s.points.map((p) => {
      const x = X(p[0]).toFixed(1); const y = Y(p[1]).toFixed(1);
      if (p[2]) return `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="#FFFFFF" stroke="${s.color}" stroke-width="2"/>`;
      return markers ? `<circle cx="${x}" cy="${y}" r="2.8" fill="${s.color}"/>` : '';
    }).join('');
    return `<g class="series" data-i="${i}" opacity="${s.opacity ?? 1}"><path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 2.2}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="6 4"' : ''}/>${dots}</g>`;
  }).join('');

  let ends = '';
  if (endLabels) {
    const shown = series.map((s, i) => ({ s, i })).filter(({ s }) => s.points.length && (s.opacity ?? 1) === 1);
    const at = spread(shown.map(({ s }) => Y(s.points.at(-1)[1])), 15, H - M.b);
    ends = shown.map(({ s, i }, k) => `<g class="series" data-i="${i}"><text class="endlabel" x="${W - M.r + 8}" y="${at[k] + 4}" fill="${s.color}">${esc(s.label ?? s.name)}</text></g>`).join('');
  }

  el.innerHTML = `<div class="chart-wrap">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label ?? 'Gráfico')}">
      ${bandRects}${grid}<line class="axis" x1="${M.l}" x2="${W - M.r}" y1="${H - M.b}" y2="${H - M.b}"/>${xAxis}
      ${yTitle ? `<text class="title" x="4" y="14">${esc(yTitle)}</text>` : ''}
      ${xTitle ? `<text class="title" x="${M.l + iw / 2}" y="${H - 6}" text-anchor="middle">${esc(xTitle)}</text>` : ''}
      ${lines}${ends}
      <line class="guide" y1="${M.t}" y2="${H - M.b}" visibility="hidden"/>
      <rect class="hit" x="${M.l}" y="${M.t}" width="${iw}" height="${ih}" fill="transparent"/></svg>
    <div class="tip" hidden></div></div>`;

  const svg = el.querySelector('svg'); const hit = el.querySelector('.hit');
  const guide = el.querySelector('.guide'); const tip = el.querySelector('.tip');
  const near = (points, v) => {
    let lo = 0; let hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid][0] < v) lo = mid; else hi = mid; }
    return Math.abs(points[lo][0] - v) <= Math.abs(points[hi][0] - v) ? points[lo] : points[hi];
  };
  const setCursor = (v) => {
    guide.setAttribute('visibility', v === null ? 'hidden' : 'visible');
    if (v !== null) { const x = X(Math.max(x0, Math.min(x1, v))); guide.setAttribute('x1', x); guide.setAttribute('x2', x); }
  };
  const focus = (i) => {
    for (const g of el.querySelectorAll('.series')) {
      const base = series[+g.dataset.i].opacity ?? 1;
      g.setAttribute('opacity', i === null ? base : +g.dataset.i === i ? 1 : Math.min(base, 0.25));
    }
  };

  hit.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    let v = x0 + ((((e.clientX - box.left) / box.width) * W - M.l) / iw) * (x1 - x0);
    v = Math.max(x0, Math.min(x1, v));
    if (integerX) v = Math.round(v);
    setCursor(v);
    const py = ((e.clientY - box.top) / box.height) * H;
    const rows = series.map((s, i) => ({ s, i, p: s.points.length ? near(s.points, v) : null }))
      .filter(({ s, p }) => p && !s.silent && (!integerX || p[0] === v))
      .sort((a, b) => (invertY ? a.p[1] - b.p[1] : b.p[1] - a.p[1]));
    const closest = series.length > 1 ? rows.reduce((best, r) => (!best || Math.abs(Y(r.p[1]) - py) < Math.abs(Y(best.p[1]) - py) ? r : best), null) : null;
    focus(closest ? closest.i : null);
    // como máximo 10 filas, siempre incluyendo la resaltada
    let shown = rows.slice(0, 10);
    if (closest && !shown.includes(closest)) shown = [...rows.slice(0, 9), closest];
    tip.innerHTML = `<h4>${esc(xFmt(Math.round(v)))}</h4><ul>${shown.map((r) =>
      `<li class="${r === closest ? 'focus' : ''}"><span class="dot" style="--c:${r.s.color}"></span><span class="tn">${esc(r.s.name)}</span><b>${esc(tipFmt(r.p[1]))}</b></li>`).join('')}${rows.length > shown.length ? `<li>y ${rows.length - shown.length} más</li>` : ''}</ul>`;
    tip.hidden = false;
    const tx = (X(v) / W) * box.width;
    tip.style.left = `${Math.max(4, tx > box.width * 0.55 ? tx - tip.offsetWidth - 16 : tx + 16)}px`;
    tip.style.top = '8px';
    onHover?.(v);
  });
  hit.addEventListener('pointerleave', () => { tip.hidden = true; setCursor(null); focus(null); });
  return { setCursor };
}
