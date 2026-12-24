// Trazada sobre el mapa y delta de tiempo, a partir de la telemetría de una o dos vueltas.
import { esc } from './ui.js';

/** Muestras como objetos, con distancia siempre creciente. */
export function toPoints(trace) {
  const out = [];
  for (const row of trace.samples) {
    const p = Object.fromEntries(trace.fields.map((f, i) => [f, row[i]]));
    if (!out.length || p.dist > out.at(-1).dist) out.push(p);
  }
  return out;
}

/** Valores en una distancia concreta (interpolando entre muestras). */
export function at(points, dist) {
  let lo = 0; let hi = points.length - 1;
  if (dist <= points[lo].dist) return points[lo];
  if (dist >= points[hi].dist) return points[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].dist < dist) lo = mid; else hi = mid; }
  const a = points[lo]; const b = points[hi];
  const k = (dist - a.dist) / (b.dist - a.dist);
  const mix = (f) => a[f] + (b[f] - a[f]) * k;
  const near = k < 0.5 ? a : b;
  return { ...near, dist, time: mix('time'), speed: mix('speed'), x: mix('x'), z: mix('z') };
}

/** [[distancia, segundos]]: positivo = A va por detrás de B en ese punto. */
export function deltaSeries(a, b, step = 10) {
  const from = Math.max(a[0].dist, b[0].dist);
  const to = Math.min(a.at(-1).dist, b.at(-1).dist);
  const out = [];
  for (let d = from; d <= to; d += step) out.push([Math.round(d), (at(a, d).time - at(b, d).time) / 1000]);
  return out;
}

/** Valores en un instante concreto de la vuelta (milisegundos desde la salida). */
export function atTime(points, ms) {
  let lo = 0; let hi = points.length - 1;
  if (ms <= points[lo].time) return points[lo];
  if (ms >= points[hi].time) return points[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].time < ms) lo = mid; else hi = mid; }
  const a = points[lo]; const b = points[hi];
  const k = (ms - a.time) / ((b.time - a.time) || 1);
  const mix = (f) => a[f] + (b[f] - a[f]) * k;
  const near = k < 0.5 ? a : b;
  return { ...near, time: ms, dist: mix('dist'), speed: mix('speed'), x: mix('x'), z: mix('z') };
}

/** Tramos de `step` metros con lo que cambia la diferencia: positivo = A pierde tiempo ahí. */
export function heatSegments(a, b, step = 20) {
  const from = Math.max(a[0].dist, b[0].dist);
  const to = Math.min(a.at(-1).dist, b.at(-1).dist);
  const out = [];
  let before = at(a, from).time - at(b, from).time;
  for (let d = from + step; d <= to; d += step) {
    const now = at(a, d).time - at(b, d).time;
    out.push({ from: d - step, to: d, slope: (now - before) / 1000 });
    before = now;
  }
  // se suaviza con los tramos vecinos para que el color no parpadee con el ruido de la telemetría
  return out.map((s, i) => {
    const near = out.slice(Math.max(0, i - 2), i + 3);
    return { ...s, slope: near.reduce((sum, n) => sum + n.slope, 0) / near.length };
  });
}

/** Las zonas (ventanas de `window` metros) donde A más pierde frente a B, sin solaparse. */
export function lossZones(a, b, { window = 150, step = 10, min = 0.02, count = 3 } = {}) {
  const d = deltaSeries(a, b, step);
  const n = Math.round(window / step);
  const found = [];
  for (let i = 0; i + n < d.length; i++) found.push({ from: d[i][0], to: d[i + n][0], lost: d[i + n][1] - d[i][1] });
  found.sort((x, y) => y.lost - x.lost);
  const picked = [];
  for (const z of found) {
    if (z.lost < min) break;
    if (picked.every((p) => z.to <= p.from || z.from >= p.to)) picked.push(z);
    if (picked.length === count) break;
  }
  return picked.sort((x, y) => x.from - y.from);
}

const slice = (points, from, to) => [at(points, from), ...points.filter((p) => p.dist > from && p.dist < to), at(points, to)];

export const fmtDelta = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(3).replace('.', ',')} s`;

/** laps: [{ name, color, points }]; la primera sirve además para dibujar el circuito. */
export function mountTrackMap(el, laps, { sector2, sector3, onMove, replay = false, heat = [] } = {}) {
  const drawn = laps.filter((l) => l.points.some((p) => p.x || p.z));
  if (!drawn.length) { el.innerHTML = '<div class="empty">Esta vuelta no tiene datos de posición.</div>'; return null; }
  const all = drawn.flatMap((l) => l.points);
  const xs = all.map((p) => p.x); const zs = all.map((p) => p.z);
  const pad = 0.06 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 100);
  const home = [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...zs) - Math.min(...zs) + 2 * pad];
  let view = [...home];
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.z}`).join('');
  const ref = drawn[0].points;
  const length = Math.max(...drawn.map((l) => l.points.at(-1).dist));
  const peak = Math.max(1e-6, ...heat.map((s) => Math.abs(s.slope)));
  const marks = [[0, 'Meta'], [sector2, 'S2'], [sector3, 'S3']].filter(([d, n]) => n === 'Meta' || (d > 0 && d < length));

  el.innerHTML = `<div class="trackmap">
    <svg preserveAspectRatio="xMidYMid meet" role="img" aria-label="Trazada sobre el circuito">
      <path d="${path(ref)}" class="asphalt"/>
      ${replay && heat.length ? heat.map((s) => `<path d="${path(slice(ref, s.from, s.to))}" class="heat ${Math.abs(s.slope) < peak * 0.15 ? 'even' : s.slope > 0 ? 'loss' : 'gain'}" style="opacity:${(0.25 + 0.75 * Math.min(1, Math.abs(s.slope) / peak)).toFixed(2)}" fill="none" vector-effect="non-scaling-stroke"/>`).join('')
        : drawn.map((l, i) => `<path d="${path(l.points)}" fill="none" stroke="${l.color}" stroke-width="${i ? 2 : 6}" vector-effect="non-scaling-stroke"/>`).join('')}
      ${marks.map(([d, n]) => { const p = at(ref, d); return `<g class="mark" data-x="${p.x}" data-z="${p.z}"><circle/><text>${n}</text></g>`; }).join('')}
      ${drawn.map((l) => `<circle class="car" fill="${l.color}" stroke="#fff"/>`).join('')}
    </svg>
    <button class="btn small ghost map-reset" type="button">Ver todo</button>
  </div>
  <p class="hint">Rueda del ratón para acercar, arrastra para moverte.</p>
  ${replay ? '' : `<label class="scrub">Distancia <input type="range" min="0" max="${Math.floor(length)}" step="1" value="0"><output></output></label>
  <div class="readout"></div>`}`;

  const svg = el.querySelector('svg');
  const slider = el.querySelector('input[type=range]');
  const cars = [...el.querySelectorAll('.car')];
  const output = el.querySelector('output');
  const readout = el.querySelector('.readout');

  // los radios y textos se recalculan para que no crezcan al acercar
  const rescale = () => {
    svg.setAttribute('viewBox', view.join(' '));
    const box = svg.getBoundingClientRect();
    const px = Math.max(view[2] / (box.width || 900), view[3] / (box.height || 480));
    for (const g of el.querySelectorAll('.mark')) {
      const c = g.querySelector('circle'); const t = g.querySelector('text');
      c.setAttribute('cx', g.dataset.x); c.setAttribute('cy', g.dataset.z); c.setAttribute('r', 3.5 * px);
      t.setAttribute('x', +g.dataset.x + 7 * px); t.setAttribute('y', +g.dataset.z - 6 * px); t.style.fontSize = `${12 * px}px`;
    }
    for (const c of cars) { c.setAttribute('r', 6 * px); c.setAttribute('stroke-width', 1.5 * px); }
    el.querySelector('.asphalt').style.strokeWidth = `${Math.max(14, 16 * px)}px`;
  };

  const move = () => {
    if (!slider) return;
    const d = +slider.value;
    const now = drawn.map((l) => at(l.points, d));
    now.forEach((p, i) => { cars[i].setAttribute('cx', p.x); cars[i].setAttribute('cy', p.z); });
    output.textContent = `${d} m`;
    readout.innerHTML = drawn.map((l, i) => {
      const p = now[i];
      return `<div style="--c:${l.color}"><b>${esc(l.name)}</b><span>${Math.round(p.speed)} km/h</span><span>Acelerador ${p.throttle} %</span><span>Freno ${p.brake} %</span><span>Marcha ${p.gear}</span><span>${(p.time / 1000).toFixed(3).replace('.', ',')} s</span></div>`;
    }).join('') + (drawn.length === 2 ? `<div class="gap"><b>Delta en este punto</b><span>${fmtDelta((now[0].time - now[1].time) / 1000)}</span></div>` : '');
  };

  slider?.addEventListener('input', () => { move(); onMove?.(+slider.value); });
  el.querySelector('.map-reset').addEventListener('click', () => { view = [...home]; rescale(); });
  const toMap = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = toMap(e);
    const k = e.deltaY < 0 ? 0.8 : 1.25;
    const w = Math.min(home[2], Math.max(home[2] / 25, view[2] * k));
    const f = w / view[2];
    view = [p.x - (p.x - view[0]) * f, p.y - (p.y - view[1]) * f, w, view[3] * f];
    rescale();
  }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', (e) => { drag = toMap(e); svg.setPointerCapture(e.pointerId); });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = toMap(e);
    view = [view[0] - (p.x - drag.x), view[1] - (p.y - drag.y), view[2], view[3]];
    rescale();
  });
  svg.addEventListener('pointerup', () => { drag = null; });
  rescale();
  move();
  return {
    set(d) { if (slider) { slider.value = Math.round(d); move(); } },
    /** Coloca cada coche donde se le diga ({ x, z }), sin exigir la misma distancia. */
    setCars(places) { places.forEach((p, i) => { if (cars[i]) { cars[i].setAttribute('cx', p.x); cars[i].setAttribute('cy', p.z); } }); },
  };
}
