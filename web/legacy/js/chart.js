// Evolución del campeonato: puntos, distancia al líder o posición.
import { lineChart } from './lines.js';

// Colores de las series: deben distinguirse entre sí sobre fondo blanco.
export const PALETTE = ['#D50A0A', '#0067FF', '#00855A', '#E06C00', '#8A2BD9', '#15151E', '#0093A8', '#C2187A', '#8A7A00', '#4C5BD4', '#8A5A3B', '#5F7D8C'];

export const shortName = (n) => {
  const sur = n.split(' ').find((p) => p.length > 1 && p === p.toUpperCase() && /\p{Lu}/u.test(p));
  const s = sur ?? n;
  return s.length > 14 ? `${s.slice(0, 13)}…` : s;
};

/** sel: [{ driver, color, dash }] · mode: 'points' | 'gap' | 'rank' */
export function renderChart(el, st, sel, mode) {
  const n = st.rounds.length;
  if (!n) { el.innerHTML = '<div class="empty">Cuando haya una carrera verás aquí la evolución.</div>'; return; }
  const leader = st.rounds.map((_, i) => Math.max(...st.drivers.map((d) => d.cum[i])));
  const values = {
    points: (d) => [0, ...d.cum],
    gap: (d) => [0, ...d.cum.map((v, i) => leader[i] - v)],
    rank: (d) => [null, ...d.rankAt],
  }[mode];
  const round = (i) => (i ? `R${st.rounds[i - 1].number}${st.rounds[i - 1].name ? ` · ${st.rounds[i - 1].name.replace('GP de ', '')}` : ''}` : 'Inicio');
  const fmt = { points: (v) => `${Math.round(v)}`, gap: (v) => (v ? `−${Math.round(v)}` : '0'), rank: (v) => `${Math.round(v)}º` }[mode];
  lineChart(el, {
    label: 'Evolución del campeonato', height: 440, integerX: true, endLabels: true,
    invertY: mode !== 'points', yMin: mode === 'rank' ? 1 : 0, yFmt: fmt,
    yTitle: { points: 'Puntos acumulados', gap: 'Puntos por detrás del líder', rank: 'Posición en el campeonato' }[mode],
    xFmt: (v) => (n > 8 && v ? `R${st.rounds[v - 1]?.number}` : round(v)),
    series: sel.map((s) => {
      const points = values(s.driver).map((v, i) => (v === null ? null : [i, v])).filter(Boolean);
      return { name: s.driver.name, label: `${shortName(s.driver.name)} ${fmt(points.at(-1)[1])}`, color: s.color, dash: s.dash, width: 2.6, points };
    }),
  });
}
