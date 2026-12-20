// Sección "Sesiones": listado y ficha de cada una, contada desde el punto de vista de "mi piloto".
import { esc, teamColor } from './ui.js';
import { api } from './api.js';
import { flag } from './flags.js';
import { GP_2025 } from './calendar.js';
import { lineChart } from './lines.js';
import { compoundBadge, fmtMs } from './detail.js';

const MODES = {
  4: 'Grand Prix', 5: 'Contrarreloj', 6: 'Pantalla dividida', 7: 'Multijugador online', 15: 'Evento semanal online', 17: 'Modo historia',
  27: 'Carrera Mi Equipo', 28: 'Carrera de piloto', 29: 'Carrera online', 30: 'Carrera desafío', 75: 'Modo historia APXGP',
};
const WEATHER = ['Despejado', 'Algo nublado', 'Nublado', 'Lluvia ligera', 'Lluvia fuerte', 'Tormenta'];
const TYPES = ['Carrera', 'Sprint', 'Clasificación', 'Práctica', 'Contrarreloj', 'Otra'];
const PARTS = [['engineICEWear', 'Motor térmico'], ['engineTCWear', 'Turbo'], ['engineMGUHWear', 'MGU-H'], ['engineMGUKWear', 'MGU-K'], ['engineESWear', 'Batería'], ['engineCEWear', 'Electrónica'], ['gearBoxDamage', 'Caja de cambios']];
const BODY = [['frontLeftWingDamage', 'Alerón delantero izq.'], ['frontRightWingDamage', 'Alerón delantero der.'], ['rearWingDamage', 'Alerón trasero'], ['floorDamage', 'Suelo'], ['diffuserDamage', 'Difusor'], ['sidepodDamage', 'Pontones'], ['engineDamage', 'Motor']];
const SETUP = [
  ['Aerodinámica', [['frontWing', 'Alerón delantero'], ['rearWing', 'Alerón trasero']]],
  ['Transmisión', [['onThrottle', 'Diferencial acelerando', '%'], ['offThrottle', 'Diferencial sin acelerar', '%']]],
  ['Geometría', [['frontCamber', 'Caída delantera', '°'], ['rearCamber', 'Caída trasera', '°'], ['frontToe', 'Convergencia delantera', '°'], ['rearToe', 'Convergencia trasera', '°']]],
  ['Suspensión', [['frontSuspension', 'Delantera'], ['rearSuspension', 'Trasera'], ['frontAntiRollBar', 'Estabilizadora del.'], ['rearAntiRollBar', 'Estabilizadora tras.'], ['frontSuspensionHeight', 'Altura delantera'], ['rearSuspensionHeight', 'Altura trasera']]],
  ['Frenos', [['brakePressure', 'Presión', '%'], ['brakeBias', 'Reparto delantero', '%'], ['engineBraking', 'Freno motor', '%']]],
  ['Neumáticos', [['frontLeftTyrePressure', 'Presión del. izq.', 'psi'], ['frontRightTyrePressure', 'Presión del. der.', 'psi'], ['rearLeftTyrePressure', 'Presión tras. izq.', 'psi'], ['rearRightTyrePressure', 'Presión tras. der.', 'psi'], ['fuelLoad', 'Combustible', 'kg']]],
];

const fmtDate = (iso, style = 'medium') => new Date(iso).toLocaleString('es-ES', { dateStyle: style, timeStyle: 'short' });
const num = (v, d = 1) => (Number.isInteger(v) ? String(v) : v.toFixed(d).replace('.', ','));
const resolver = (aliases) => (name) => { let n = name; const seen = new Set(); while (aliases[n] && !seen.has(n)) { seen.add(n); n = aliases[n]; } return n; };
const table = (head, rows) => `<div class="scroll"><table class="tbl"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const section = (title, body, hint = '') => `<section class="section"><h3>${title}</h3>${hint ? `<p class="hint">${hint}</p>` : ''}${body}</section>`;
const fact = (title, value, note = '') => `<div class="fact"><h4>${title}</h4><b>${value}</b><span>${note}</span></div>`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const level = (v) => (v < 25 ? 'lv0' : v < 50 ? 'lv1' : v < 75 ? 'lv2' : 'lv3');

const allSessions = (data) => data.rounds.flatMap((r) => r.sessions.map((s) => ({ ...s, round: r })));
const trackName = (s) => s.gp || (s.round.number ? s.round.name : '') || `Carrera ${s.round.number}`;
const circuitName = (s) => s.circuit || GP_2025.find((g) => g.value === trackName(s))?.label.split(' — ')[1] || '';

export function modeName(s) {
  if (s.type === 'Contrarreloj') return 'Contrarreloj';
  if (s.gameMode !== null && s.gameMode !== undefined) {
    const name = MODES[s.gameMode];
    if (s.online && !/online|Multijugador/i.test(name ?? '')) return name ? `Multijugador, ${name}` : 'Multijugador';
    return name ?? (s.online ? 'Multijugador' : 'Un jugador');
  }
  // un CSV no dice la modalidad: si hay dos o más jugadores, fue multijugador
  return s.results.filter((r) => r.human).length >= 2 ? 'Multijugador' : 'Sin datos';
}

/** Jugadores que aparecen en la temporada y cuál se toma por defecto como "yo". */
export function players(data) {
  const res = resolver(data.aliases);
  const count = new Map();
  for (const s of allSessions(data)) {
    for (const r of s.results) if (r.human) count.set(res(r.driver), (count.get(res(r.driver)) ?? 0) + 1);
    if (s.player) count.set(res(s.player), (count.get(res(s.player)) ?? 0) + 100); // quien usa este equipo
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/** Mi fila en una sesión: el piloto elegido y, si no está, el jugador que capturó la telemetría. */
function myResult(s, me, res) {
  return s.results.find((r) => res(r.driver) === me) ?? (s.player ? s.results.find((r) => res(r.driver) === res(s.player)) : undefined);
}

const resultText = (s, r) => {
  if (!r) return '<span class="dim">No participaste</span>';
  if (s.type === 'Contrarreloj') return `<b>${esc(r.best)}</b> <span class="dim">mejor vuelta</span>`;
  if (r.status !== 'FIN') return `<b class="out-text">${esc(r.status)}</b>`;
  const points = s.type === 'Carrera' || s.type === 'Sprint';
  return `<b class="place p${r.pos <= 3 ? r.pos : 0}">${r.pos}º</b> <span class="dim">${points ? `${r.points} puntos` : esc(r.best)}</span>`;
};

export function sessionsList(data, me, filters) {
  const res = resolver(data.aliases);
  const all = allSessions(data).sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  if (!all.length) return '<div class="empty sheet"><h3>Todavía no hay sesiones</h3><p>Importa los resultados del juego o deja la app abierta mientras corres.</p></div>';
  const list = all.filter((s) => (!filters.type || s.type === filters.type) && (!filters.mode || modeName(s) === filters.mode));
  const options = (values, current, first) => `<option value="">${first}</option>${values.map((v) => `<option ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
  const names = players(data);
  const rows = list.map((s) => {
    const r = myResult(s, me, res);
    return `<tr class="clickable" data-action="open-session" data-session="${s.id}">
      <td><div class="track-cell">${flag(trackName(s))}<div><a href="#sesiones/${s.id}">${esc(trackName(s))}</a><small>${esc(circuitName(s))}</small></div></div></td>
      <td class="two">${esc(s.type)}<small>${esc(modeName(s))}</small></td>
      <td class="team">${r ? `<span class="swatch" style="background:${teamColor(r.team)}"></span>${esc(r.team)}` : '–'}</td>
      <td>${resultText(s, r)}</td>
      <td class="dim">${esc(fmtDate(s.playedAt))}</td>
    </tr>`;
  }).join('');
  return `
    <div class="toolbar">
      <label>Mi piloto <select id="me-select">${names.length ? names.map((n) => `<option ${n === me ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option value="">Sin jugadores</option>'}</select></label>
      <label>Sesión <select data-filter="type">${options(TYPES.filter((t) => all.some((s) => s.type === t)), filters.type, 'Todas')}</select></label>
      <label>Modalidad <select data-filter="mode">${options([...new Set(all.map(modeName))], filters.mode, 'Todas')}</select></label>
      <span class="dim end">${list.length} ${list.length === 1 ? 'sesión' : 'sesiones'}</span>
    </div>
    <div class="sheet scroll"><table class="tbl sessions">
      <thead><tr><th>Pista</th><th>Sesión y modalidad</th><th>Mi equipo</th><th>Resultado</th><th>Fecha</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="dim">Ninguna sesión coincide con el filtro.</td></tr>'}</tbody>
    </table></div>`;
}

const DETAIL_TABS = [['summary', 'Resumen'], ['class', 'Clasificación'], ['laps', 'Vueltas y ritmo'], ['tyres', 'Neumáticos'], ['car', 'Coche y reglaje'], ['incidents', 'Incidentes']];
const NEEDS_TELEMETRY = new Set(['laps', 'tyres', 'car']);

export async function mountSession(root, { data, sessionId, me, tab, onTab }) {
  const s = allSessions(data).find((x) => x.id === sessionId);
  if (!s) { root.innerHTML = '<div class="empty sheet"><h3>Esa sesión ya no existe</h3><a class="btn primary" href="#sesiones">Volver al listado</a></div>'; return; }
  const res = resolver(data.aliases);
  const tel = s.telemetry ? await api.telemetry(s.id) : null;
  const mine = myResult(s, me, res);
  const car = tel?.drivers.find((d) => mine && res(d.driver) === res(mine.driver))?.car;
  const myLaps = tel?.laps.filter((l) => l.car === car) ?? [];
  const myStints = tel?.stints.filter((x) => x.car === car) ?? [];
  const points = s.type === 'Carrera' || s.type === 'Sprint';
  const timed = myLaps.filter((l) => l.time && !l.pit && (l.lap > 1 || s.type === 'Contrarreloj')).map((l) => l.time);
  const validMin = (laps, k) => Math.min(...laps.filter((l) => l[k] > 0 && l.valid).map((l) => l[k]));
  let current = DETAIL_TABS.some(([id]) => id === tab) && (tel || !NEEDS_TELEMETRY.has(tab)) ? tab : 'summary';
  const onlyMine = { value: false };

  function summary() {
    const temps = (k) => { const v = tel.weather.map((w) => w[k]); return v.length ? (Math.min(...v) === Math.max(...v) ? `${v[0]} °C` : `${Math.min(...v)} a ${Math.max(...v)} °C`) : '–'; };
    const weather = tel ? [...new Set(tel.weather.map((w) => WEATHER[w.weather]))].join(', luego ') : '';
    const gain = mine && mine.grid ? mine.grid - mine.pos : 0;
    const best = tel?.laps.length ? validMin(tel.laps, 'time') : Math.min(...s.results.map((r) => r.bestMs ?? Infinity));
    const changes = myStints.slice(1).map((x, i) => `<li>Vuelta ${myStints[i].endLap}: de ${compoundBadge(myStints[i].compound)} a ${compoundBadge(x.compound)}</li>`).join('');
    const incidents = s.incidents.filter((i) => mine && res(i.driver) === res(mine.driver));
    if (!mine) return '<div class="empty">Tu piloto no aparece en esta sesión. Cámbialo en «Mi piloto», en el listado.</div>';
    return `<div class="facts">
        ${fact('Posición final', mine.status === 'FIN' ? `${mine.pos}º` : esc(mine.status), mine.grid ? `Salida ${mine.grid}º${gain ? `, ${gain > 0 ? 'ganaste' : 'perdiste'} ${Math.abs(gain)}` : ''}` : `de ${s.results.length}`)}
        ${fact('Puntos', points ? mine.points : '–', points ? '' : 'Esta sesión no puntúa')}
        ${fact('Vueltas', tel ? myLaps.length : '–', tel ? `${tel.session.totalLaps > 1 ? `de ${tel.session.totalLaps}` : ''}` : 'El CSV no lo incluye')}
        ${fact('Mejor vuelta', esc(mine.best || '–'), mine.bestMs && mine.bestMs <= best ? 'La más rápida de la sesión' : mine.bestMs && Number.isFinite(best) ? `a ${num((mine.bestMs - best) / 1000, 3)} s de la más rápida` : '')}
        ${fact('Piloto', esc(res(mine.driver)), esc(mine.team))}
        ${fact('Clima', weather || '–', tel ? `Pista ${temps('trackTemp')}, aire ${temps('airTemp')}` : 'El CSV no lo incluye')}
        ${fact('Ritmo medio', timed.length ? fmtMs(median(timed)) : '–', timed.length ? 'Vuelta típica, sin salida ni boxes' : '')}
        ${fact('Paradas', mine.stops, changes ? '' : 'Sin cambios de neumáticos registrados')}
      </div>
      ${changes ? section('Cambios de neumáticos', `<ul class="plain">${changes}</ul>`) : ''}
      ${section('Tus incidentes', incidents.length ? incidentTable(incidents) : '<p class="hint">Sin incidentes.</p>')}`;
  }

  const classification = () => section('Clasificación final', table(['Pos.', 'Piloto', 'Equipo', 'Salida', 'Paradas', 'Mejor vuelta', 'Tiempo', 'Puntos'], s.results.map((r) => `
    <tr class="${mine && r.id === mine.id ? 'me' : ''}"><td class="pos">${r.pos}</td><td class="driver">${esc(res(r.driver))}</td>
      <td class="team"><span class="swatch" style="background:${teamColor(r.team)}"></span>${esc(r.team)}</td>
      <td class="num">${r.grid || '–'}</td><td class="num">${r.stops}</td><td class="num">${esc(r.best || '–')}</td>
      <td class="num ${r.status !== 'FIN' ? 'out-text' : ''}">${esc(r.time || '–')}</td><td class="total">${r.points}</td></tr>`)));

  function laps() {
    if (!myLaps.length) return '<div class="empty">No hay vueltas tuyas en esta sesión.</div>';
    const own = Object.fromEntries(['time', 's1', 's2', 's3'].map((k) => [k, validMin(myLaps, k)]));
    const all = Object.fromEntries(['time', 's1', 's2', 's3'].map((k) => [k, validMin(tel.laps, k)]));
    const cell = (l, k) => {
      if (!l[k]) return '<td class="num">–</td>';
      if (!l.valid) return `<td class="sec invalid" title="Vuelta no válida">${fmtMs(l[k])}</td>`;
      const cls = l[k] <= all[k] ? 'best' : l[k] <= own[k] ? 'own' : 'other';
      return `<td class="sec ${cls}">${fmtMs(l[k])}</td>`;
    };
    const ideal = ['s1', 's2', 's3'].every((k) => Number.isFinite(own[k])) ? own.s1 + own.s2 + own.s3 : 0;
    const mid = median(timed);
    const spread = timed.length > 1 ? Math.sqrt(timed.reduce((a, v) => a + (v - mid) ** 2, 0) / timed.length) : 0;
    return `${section('Ritmo', `<div class="facts">
        ${fact('Vuelta típica', timed.length ? fmtMs(mid) : '–')}
        ${fact('Regularidad', spread ? `±${num(spread / 1000, 3)} s` : '–', 'Cuanto menor, más constante')}
        ${fact('Vuelta ideal', ideal ? fmtMs(ideal) : '–', 'Suma de tus mejores sectores')}
      </div><div data-chart="pace"></div>`, 'Tu tiempo en cada vuelta frente al piloto más rápido. Los cuadrados son paradas.')}
      ${section('Tus vueltas', `<div class="key"><span><i class="swatch-sec best"></i>Mejor de la sesión</span><span><i class="swatch-sec own"></i>Mejor tuya</span><span><i class="swatch-sec other"></i>Sin mejorar</span></div>
        ${table(['Vuelta', 'Sector 1', 'Sector 2', 'Sector 3', 'Tiempo', 'Puesto', 'Neumático', 'Desgaste'], myLaps.map((l) => `<tr><td class="pos">${l.lap}</td>${cell(l, 's1')}${cell(l, 's2')}${cell(l, 's3')}${cell(l, 'time')}
          <td class="num">${l.position ?? '–'}</td><td>${l.compound ? compoundBadge(l.compound) : '–'}</td><td class="num">${l.wear === null ? '–' : `${num(l.wear)} %`}</td></tr>`))}`)}
      <button class="btn" data-action="open-laps" data-session="${s.id}">Comparar mis vueltas con otros</button>`;
  }

  function drawPace() {
    const el = root.querySelector('[data-chart="pace"]');
    if (!el) return;
    const fastest = [...tel.drivers].filter((d) => d.bestMs && d.car !== car).sort((a, b) => a.bestMs - b.bestMs)[0];
    const points = (c) => tel.laps.filter((l) => l.car === c && l.time && (l.lap > 1 || s.type === 'Contrarreloj')).map((l) => [l.lap, l.time, l.pit]);
    const series = [{ name: res(mine.driver), color: '#D50A0A', width: 3, points: points(car) }];
    if (fastest) series.push({ name: res(fastest.driver), color: '#5F7D8C', width: 2, points: points(fastest.car) });
    lineChart(el, { series, height: 300, integerX: true, xFmt: (v) => `Vuelta ${v}`, yFmt: fmtMs, yTitle: 'Tiempo de vuelta', label: 'Ritmo' });
  }

  function tyres() {
    if (!myStints.length) return '<div class="empty">No hay datos de neumáticos.</div>';
    const rows = myStints.map((x) => {
      const laps = myLaps.filter((l) => l.lap >= x.startLap && l.lap <= x.endLap);
      const clean = laps.filter((l) => l.time && !l.pit && l.lap > 1).map((l) => l.time);
      const wear = [...laps].reverse().find((l) => l.wear !== null)?.wear;
      return `<tr><td class="pos">${x.stint}</td><td>${compoundBadge(x.compound)}</td><td class="num">${x.startLap} a ${x.endLap}</td><td class="num">${x.endLap - x.startLap + 1}</td>
        <td class="num">${clean.length ? fmtMs(median(clean)) : '–'}</td><td class="num">${wear === undefined ? '–' : `${num(wear)} %`}</td></tr>`;
    });
    return section('Tus juegos de neumáticos', table(['Tanda', 'Compuesto', 'Vueltas', 'Duración', 'Vuelta típica', 'Desgaste final'], rows), 'Cada fila es un juego de neumáticos; entre fila y fila hubo un cambio.');
  }

  function carTab() {
    const damage = tel.damage.find((d) => d.car === car);
    const setup = tel.setups.find((x) => x.car === car);
    const gauges = (parts) => `<div class="parts">${parts.map(([label, v]) => `<div class="part ${level(v)}"><span>${label}</span><b>${Math.round(v)} %</b><i style="width:${Math.min(100, v)}%"></i></div>`).join('')}</div>`;
    const state = damage ? `${section('Estado del coche al terminar', gauges(BODY.map(([k, l]) => [l, damage[k]])), 'Porcentaje de daño.')}
      ${section('Desgaste de neumáticos', gauges([['Delantero izq.', damage.tyresWear[2]], ['Delantero der.', damage.tyresWear[3]], ['Trasero izq.', damage.tyresWear[0]], ['Trasero der.', damage.tyresWear[1]]]))}
      ${section('Motor y caja de cambios', gauges(PARTS.map(([k, l]) => [l, damage[k]])), 'Porcentaje de desgaste.')}` : '<p class="hint">No hay datos del estado del coche.</p>';
    const sheet = setup ? `<div class="setup">${SETUP.map(([group, items]) => `<div><h4>${group}</h4><dl>${items.map(([k, label, unit]) => `<dt>${label}</dt><dd>${num(setup[k], 2)}${unit ? ` ${unit}` : ''}</dd>`).join('')}</dl></div>`).join('')}</div>` : '<p class="hint">El juego no envió el reglaje de este coche.</p>';
    return `${state}${section('Reglaje', sheet)}`;
  }

  const incidentTable = (list) => table(['Vuelta', 'Piloto', 'Qué pasó', 'Sanción'], list.map((i) => `<tr class="${mine && res(i.driver) === res(mine.driver) ? 'me' : ''}"><td class="num">${i.lap}</td><td>${esc(res(i.driver))}</td><td>${esc(i.incident)}</td><td>${esc(i.penalty)}</td></tr>`));
  function incidents() {
    const list = onlyMine.value ? s.incidents.filter((i) => mine && res(i.driver) === res(mine.driver)) : s.incidents;
    return section('Incidentes', `<div class="toolbar"><label class="check"><input type="checkbox" data-mine ${onlyMine.value ? 'checked' : ''}> Solo los míos</label></div>${list.length ? incidentTable(list) : '<p class="hint">Sin incidentes.</p>'}`);
  }

  function editor() {
    const rounds = data.rounds.map((r) => `<option value="${r.id}" ${r.id === s.round.id ? 'selected' : ''}>${r.number ? `${r.number}. ` : ''}${esc(r.name || `Carrera ${r.number}`)}</option>`).join('');
    return `<details class="edit sheet pad"><summary>Corregir datos de esta sesión</summary>
      <div class="toolbar">
        <label>Tipo <select data-action="set-type" data-session="${s.id}">${TYPES.map((t) => `<option ${t === s.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Carrera <select data-action="move-session" data-session="${s.id}">${rounds}</select></label>
        ${s.round.number ? `<button class="link" data-action="rename-round" data-round="${s.round.id}" data-name="${esc(s.round.name)}">Cambiar Gran Premio</button>
        <button class="link" data-action="move-round" data-dir="up" data-round="${s.round.id}">Mover antes</button>
        <button class="link" data-action="move-round" data-dir="down" data-round="${s.round.id}">Mover después</button>` : ''}
        <button class="link danger" data-action="delete-session" data-session="${s.id}">Eliminar sesión</button>
      </div></details>`;
  }

  function paint() {
    const tabs = DETAIL_TABS.filter(([id]) => tel || !NEEDS_TELEMETRY.has(id));
    const views = { summary, class: classification, laps, tyres, car: carTab, incidents };
    root.innerHTML = `
      <a class="link back" href="#sesiones">Volver al listado</a>
      <header class="session-hero sheet">
        ${flag(trackName(s))}
        <div><h2>${esc(trackName(s))}</h2><span>${esc([circuitName(s), s.type, modeName(s), fmtDate(s.playedAt, 'long')].filter(Boolean).join(' · '))}</span></div>
      </header>
      <nav class="tabs">${tabs.map(([id, t]) => `<button class="tab ${current === id ? 'on' : ''}" data-tab="${id}">${t}</button>`).join('')}</nav>
      <div class="sheet pad">${views[current]()}</div>
      ${tel ? '' : '<p class="hint">Esta sesión viene de un CSV. Vueltas, neumáticos, coche y clima solo existen en las capturadas mientras corres.</p>'}
      ${editor()}`;
    if (current === 'laps') drawPace();
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button[data-tab]');
    if (!t) return;
    current = t.dataset.tab; onTab?.(current); paint();
  });
  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-mine]')) { onlyMine.value = e.target.checked; paint(); }
  });
  paint();
}
