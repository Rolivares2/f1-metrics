// Análisis de una sesión capturada automáticamente.
import { esc, toast } from './ui.js';
import { api } from './api.js';
import { lineChart } from './lines.js';
import { PALETTE, shortName } from './chart.js';
import { picker } from './picker.js';
import { toPoints, deltaSeries, fmtDelta, mountTrackMap } from './trackmap.js';

const TABS = [['summary', 'Resumen'], ['laps', 'Vueltas'], ['positions', 'Posiciones'], ['tyres', 'Neumáticos'], ['telemetry', 'Comparar vueltas'], ['events', 'Sucesos'], ['cars', 'Coches']];
const COMPOUNDS = { 16: ['Blando', '#D9534F'], 17: ['Medio', '#E8B923'], 18: ['Duro', '#F4F1E6'], 7: ['Intermedio', '#5AA469'], 8: ['Lluvia', '#4A7FB5'] };
const WEATHER = ['Despejado', 'Algo nublado', 'Nublado', 'Lluvia ligera', 'Lluvia fuerte', 'Tormenta'];
const EVENT_NAMES = {
  SSTA: 'Inicio de sesión', SEND: 'Fin de sesión', FTLP: 'Vuelta rápida', RTMT: 'Abandono', DRSE: 'DRS activado', DRSD: 'DRS desactivado',
  TMPT: 'Compañero en boxes', CHQF: 'Bandera a cuadros', RCWN: 'Ganador', PENA: 'Sanción', SPTP: 'Punto de velocidad', STLG: 'Semáforo',
  LGOT: 'Salida', DTSV: 'Drive through cumplido', SGSV: 'Stop & Go cumplido', FLBK: 'Flashback', RDFL: 'Bandera roja', OVTK: 'Adelantamiento',
  SCAR: 'Coche de seguridad', COLL: 'Colisión',
};
const SC_TYPE = ['', 'Coche de seguridad', 'Safety virtual', 'Coche de seguridad (formación)'];
const SC_EVENT = ['desplegado', 'se retira', 'fin', 'carrera reanudada'];
const SECTORS = ['s1', 's2', 's3'];
const A_COLOR = '#0067FF'; const B_COLOR = '#FF7A00';

export const compoundBadge = (c) => {
  const [name, color] = COMPOUNDS[c] ?? ['–', 'transparent'];
  return `<span class="compound"><i style="--t:${color}"></i>${name}</span>`;
};
export const fmtMs = (v) => {
  if (!v) return '–';
  const t = Math.round(v);
  const m = Math.floor(t / 60000);
  const s = ((t % 60000) / 1000).toFixed(3).replace('.', ',');
  return m ? `${m}:${s.padStart(6, '0')}` : s;
};
const secs = (ms) => (ms / 1000).toFixed(3).replace('.', ',');
const PARTS = [['engineICEWear', 'Motor térmico'], ['engineTCWear', 'Turbo'], ['engineMGUHWear', 'MGU-H'], ['engineMGUKWear', 'MGU-K'], ['engineESWear', 'Batería'], ['engineCEWear', 'Electrónica'], ['gearBoxDamage', 'Caja de cambios']];
const onOff = ['No', 'Sí'];
// clave -> [etiqueta, texto de cada valor, clave equivalente en el paquete Session]
const ASSISTS = {
  tc: ['Control de tracción', ['No', 'Medio', 'Máximo']],
  abs: ['ABS', onOff],
  steer: ['Dirección asistida', onOff, 'steeringAssist'],
  brake: ['Ayuda de frenada', ['No', 'Baja', 'Media', 'Alta'], 'brakingAssist'],
  gearbox: ['Cambio', ['–', 'Manual', 'Manual con sugerencia', 'Automático'], 'gearboxAssist'],
  line: ['Trazada en pista', ['No', 'Solo curvas', 'Completa'], 'dynamicRacingLine'],
  ers: ['ERS automático', onOff, 'ERSAssist'],
  drs: ['DRS automático', onOff, 'DRSAssist'],
  pit: ['Ayuda en boxes', onOff, 'pitAssist'],
  pitRelease: ['Salida de boxes', onOff, 'pitReleaseAssist'],
};
const assistText = (key, v) => (v === undefined || v === null ? '–' : ASSISTS[key][1][v] ?? v);
const level = (v) => (v < 25 ? 'lv0' : v < 50 ? 'lv1' : v < 75 ? 'lv2' : 'lv3');
const table = (head, rows, cls = '') => `<div class="scroll"><table class="tbl ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const section = (title, hint, body) => `<section class="section"><h3>${title}</h3>${hint ? `<p class="hint">${hint}</p>` : ''}${body}</section>`;
const quantile = (sorted, q) => {
  const i = (sorted.length - 1) * q; const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
};

export function mountDetail(root, data, { tabs = TABS.map((t) => t[0]), tab, onTab } = {}) {
  const { session, drivers } = data;
  const byCar = new Map(drivers.map((d) => [d.car, d]));
  const name = (car) => byCar.get(car)?.driver ?? (car === null || car === undefined ? '' : `Coche ${car + 1}`);
  const lapsOf = new Map(drivers.map((d) => [d.car, data.laps.filter((l) => l.car === d.car)]));
  const player = drivers.find((d) => d.isPlayer) ?? drivers.find((d) => !d.ai) ?? drivers[0];
  const color = (car) => PALETTE[drivers.findIndex((d) => d.car === car) % PALETTE.length];
  const isRace = session.type === 'Carrera' || session.type === 'Sprint';
  const bestCar = [...drivers].filter((d) => d.bestMs).sort((a, b) => a.bestMs - b.bestMs)[0];
  const validMin = (laps, key) => Math.min(...laps.filter((l) => l[key] > 0 && l.valid).map((l) => l[key]));
  const sessionBest = Object.fromEntries(['time', ...SECTORS].map((k) => [k, validMin(data.laps, k)]));

  const bestLap = (car) => [...(lapsOf.get(car) ?? [])].filter((l) => l.time && data.traces.some((t) => t.car === car && t.lap === l.lap)).sort((a, b) => a.time - b.time)[0]?.lap
    ?? data.traces.find((t) => t.car === car)?.lap;

  const podium = new Set([...drivers.slice(0, 3), player].filter(Boolean).map((d) => d.car));
  const s = {
    tab: tabs.includes(tab) ? tab : tabs[0], selected: new Set(podium), lapDriver: player?.car, clean: true, lapMode: 'time', eventFilter: '',
    a: { car: player?.car, lap: bestLap(player?.car) }, b: { car: null, lap: null },
  };
  const rival = bestCar && bestCar.car !== player?.car ? bestCar : drivers.find((d) => d.car !== player?.car);
  if (rival) s.b = { car: rival.car, lap: bestLap(rival.car) };

  const pickDrivers = () => picker(
    drivers.map((d) => ({ name: d.driver, value: `${d.position}º`, color: s.selected.has(d.car) ? color(d.car) : null, attrs: `data-d="toggle" data-car="${d.car}"` })),
    [['Podio', 'data-d="preset" data-preset="podium"'], ['Todos', 'data-d="preset" data-preset="all"'], ['Ninguno', 'data-d="preset" data-preset="none"']]);
  const split = (body) => `<div class="split">${pickDrivers()}<div>${body}</div></div>`;

  /** Vueltas bajo coche de seguridad, para sombrearlas en los gráficos. */
  function bands() {
    const out = []; let open = null;
    for (const e of data.events) {
      if (e.code !== 'SCAR' || e.data.safetyCarType === 3) continue;
      if (e.data.eventType === 0) open = { from: e.lap, label: e.data.safetyCarType === 2 ? 'VSC' : 'SC' };
      else if (open && e.data.eventType >= 2) { out.push({ ...open, to: e.lap }); open = null; }
    }
    if (open) out.push({ ...open, to: Math.max(...drivers.map((d) => d.laps)) });
    return out;
  }

  // ---------- Resumen ----------
  function summary() {
    const info = data.info;
    const temps = (k) => { const v = data.weather.map((w) => w[k]); return v.length ? (Math.min(...v) === Math.max(...v) ? `${v[0]} °C` : `${Math.min(...v)} a ${Math.max(...v)} °C`) : '–'; };
    const weathers = [...new Set(data.weather.map((w) => WEATHER[w.weather]))].join(', luego ');
    const speeds = [
      ...data.events.filter((e) => e.code === 'SPTP').map((e) => ({ car: e.car, v: e.data.speed })),
      ...data.laps.filter((l) => l.topSpeed).map((l) => ({ car: l.car, v: l.topSpeed })),
    ].sort((a, b) => b.v - a.v);
    const fact = (title, value, note = '') => `<div class="fact"><h4>${title}</h4><b>${esc(value)}</b><span>${esc(note)}</span></div>`;

    const stats = drivers.map((d) => {
      const laps = lapsOf.get(d.car);
      const clean = laps.filter((l) => l.time && !l.pit && l.lap > 1).map((l) => l.time).sort((a, b) => a - b);
      const bests = SECTORS.map((k) => validMin(laps, k));
      return { d, clean, median: clean.length ? quantile(clean, 0.5) : 0, ideal: bests.every(Number.isFinite) ? bests.reduce((a, v) => a + v, 0) : 0 };
    });

    // ritmo: caja = mitad central de las vueltas; línea negra = vuelta típica
    const paced = stats.filter((x) => x.clean.length >= 3).sort((a, b) => a.median - b.median);
    const lo = Math.min(...paced.map((x) => x.clean[0]));
    const hi = Math.max(...paced.map((x) => quantile(x.clean, 0.9)));
    const at = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo || 1)) * 100));
    const pace = paced.map((x) => {
      const [q1, q3, p90] = [quantile(x.clean, 0.25), quantile(x.clean, 0.75), quantile(x.clean, 0.9)];
      return `<div class="bar-row box-row" title="La más rápida ${fmtMs(x.clean[0])} · típica ${fmtMs(x.median)} · mitad de las vueltas entre ${fmtMs(q1)} y ${fmtMs(q3)}">
        <span class="who">${esc(x.d.driver)}</span><div class="track">
          <span class="whisker" style="left:${at(x.clean[0])}%;width:${at(p90) - at(x.clean[0])}%"></span>
          <span class="box" style="left:${at(q1)}%;width:${Math.max(0.6, at(q3) - at(q1))}%"></span>
          <span class="median" style="left:${at(x.median)}%"></span>
        </div><span class="val">${fmtMs(x.median)}</span></div>`;
    }).join('');

    const rows = stats.map(({ d, ideal }) => {
      const over = data.events.filter((e) => e.code === 'OVTK' && e.car === d.car).length;
      const passed = data.events.filter((e) => e.code === 'OVTK' && e.other === d.car).length;
      const top = speeds.find((x) => x.car === d.car)?.v;
      return `<tr class="${d.ai ? '' : 'human'}"><td class="pos">${d.position}</td><td class="driver">${esc(d.driver)}</td>
        <td class="num">${isRace ? d.grid : '–'}</td><td class="num">${d.laps}</td>
        <td class="num ${d.bestMs === sessionBest.time ? 'fl' : ''}">${fmtMs(d.bestMs)}</td><td class="num">${fmtMs(ideal)}</td>
        <td class="num">${top ? Math.round(top) : '–'}</td>
        <td class="num"><span class="up">${over}</span> / <span class="down">${passed}</span></td>
        <td class="num">${d.penaltySecs ? `${d.penaltySecs} s` : '–'}</td><td class="total">${d.points}</td></tr>`;
    });

    return `<div class="facts">
        ${fact('Vuelta rápida', bestCar ? fmtMs(bestCar.bestMs) : '–', bestCar?.driver)}
        ${fact('Velocidad máxima', speeds[0] ? `${Math.round(speeds[0].v)} km/h` : '–', speeds[0] ? name(speeds[0].car) : '')}
        ${fact('Tiempo', weathers || '–', `Pista ${temps('trackTemp')}, aire ${temps('airTemp')}`)}
        ${fact('Circuito', session.circuit || session.gp, `${(session.trackLength / 1000).toFixed(3).replace('.', ',')} km, ${session.totalLaps} vueltas, IA ${session.aiDifficulty}`)}
        ${fact('Coche de seguridad', `${info.numSafetyCarPeriods + info.numVirtualSafetyCarPeriods} veces`, `${info.numVirtualSafetyCarPeriods} virtuales, ${info.numRedFlagPeriods} banderas rojas`)}
      </div>
      ${paced.length ? section('Ritmo de carrera', 'Cuanto más a la izquierda, más rápido; cuanto más estrecha la caja, más regular. Sin la primera vuelta ni las de boxes.', `<div class="bars">${pace}</div>`) : ''}
      ${section('Todos los pilotos', 'La vuelta ideal suma los tres mejores sectores de cada piloto.', table(['Pos.', 'Piloto', 'Salida', 'Vueltas', 'Mejor vuelta', 'Vuelta ideal', 'Km/h máx.', 'Adelantó / le adelantaron', 'Sanción', 'Puntos'], rows))}`;
  }

  // ---------- Vueltas ----------
  const assistTitle = (l) => Object.entries(l.assists ?? {}).map(([k, v]) => `${ASSISTS[k]?.[0] ?? k}: ${assistText(k, v)}`).join('\n');

  function sectorGaps() {
    const rows = drivers.map((d) => {
      const laps = lapsOf.get(d.car);
      const gaps = SECTORS.map((k) => validMin(laps, k) - sessionBest[k]);
      return { d, gaps, total: gaps.reduce((a, v) => a + v, 0) };
    }).filter((x) => Number.isFinite(x.total)).sort((a, b) => a.total - b.total);
    const max = Math.max(1, ...rows.map((x) => x.total));
    const tones = ['var(--primary)', 'var(--carbon-2)', 'var(--steel)'];
    return `<div class="key">${tones.map((t, i) => `<span><i style="background:${t}"></i>Sector ${i + 1}</span>`).join('')}</div>
      <div class="bars">${rows.map((x) => `<div class="bar-row" title="${x.gaps.map((g, i) => `Sector ${i + 1}: +${secs(g)} s`).join(' · ')}">
        <span class="who">${esc(x.d.driver)}</span><div class="track">${x.gaps.map((g, i) => `<i style="width:${(g / max) * 100}%;background:${tones[i]}"></i>`).join('')}</div>
        <span class="val">+${secs(x.total)}</span></div>`).join('')}</div>`;
  }

  function laps() {
    const list = lapsOf.get(s.lapDriver) ?? [];
    const own = Object.fromEntries(['time', ...SECTORS].map((k) => [k, validMin(list, k)]));
    const cell = (l, k) => {
      if (!l[k]) return '<td class="num">–</td>';
      if (!l.valid) return `<td class="sec invalid" title="Vuelta no válida">${fmtMs(l[k])}</td>`;
      const [cls, text] = l[k] <= sessionBest[k] ? ['best', 'Mejor de la sesión'] : l[k] <= own[k] ? ['own', 'Mejor personal'] : ['other', 'Sin mejorar'];
      return `<td class="sec ${cls}" title="${text}">${fmtMs(l[k])}</td>`;
    };
    const rows = list.map((l) => `<tr>
      <td class="pos">${l.lap}</td>${cell(l, 's1')}${cell(l, 's2')}${cell(l, 's3')}${cell(l, 'time')}
      <td class="num">${l.position ?? '–'}</td><td>${l.compound ? compoundBadge(l.compound) : '–'} <span class="dim">${l.tyreAge ?? ''}</span></td>
      <td class="num">${l.wear === null ? '–' : `${String(l.wear).replace('.', ',')} %`}</td><td class="num">${l.fuel === null ? '–' : `${String(l.fuel).replace('.', ',')} kg`}</td>
      <td class="num">${l.ers === null ? '–' : `${(l.ers / 1e6).toFixed(2).replace('.', ',')} MJ`}</td><td class="num">${l.topSpeed ?? '–'}</td>
      <td class="num" title="${esc(assistTitle(l))}">${l.assists ? `${assistText('tc', l.assists.tc)} / ${assistText('abs', l.assists.abs)}` : '–'}</td><td class="num">${l.pit ? 'Boxes' : ''}</td></tr>`);

    const chartArea = split(`<div class="toolbar">
        <div class="segmented"><button class="${s.lapMode === 'time' ? 'on' : ''}" data-d="lapMode" data-mode="time">Tiempo de cada vuelta</button><button class="${s.lapMode === 'gap' ? 'on' : ''}" data-d="lapMode" data-mode="gap">Distancia al líder</button></div>
        ${s.lapMode === 'time' ? `<label class="check end"><input type="checkbox" data-d="clean" ${s.clean ? 'checked' : ''}> Sin salida ni paradas</label>` : ''}
      </div><div data-chart="laps"></div><p class="hint">Los cuadrados marcan paradas en boxes; las franjas, coche de seguridad.</p>`);

    return `${section('Ritmo vuelta a vuelta', '', chartArea)}
      ${section('Sectores', '', `<div class="toolbar"><label>Piloto <select data-d="lapDriver">${drivers.map((d) => `<option value="${d.car}" ${d.car === s.lapDriver ? 'selected' : ''}>${esc(d.driver)}</option>`).join('')}</select></label></div>
        <div class="key"><span><i class="swatch-sec best"></i>Mejor de la sesión</span><span><i class="swatch-sec own"></i>Mejor personal</span><span><i class="swatch-sec other"></i>Sin mejorar</span><span class="out-text">Tachado: vuelta no válida</span></div>
        ${table(['Vuelta', 'Sector 1', 'Sector 2', 'Sector 3', 'Tiempo', 'Puesto', 'Neumático', 'Desgaste', 'Combustible', 'Energía', 'Km/h máx.', 'Tracción / ABS', ''], rows)}`)}
      ${section('Dónde se pierde el tiempo', 'Diferencia entre el mejor sector de cada piloto y el mejor de la sesión. La barra más corta es la más rápida.', sectorGaps())}`;
  }

  // ---------- Neumáticos ----------
  function tyres() {
    const total = Math.max(1, ...drivers.map((d) => d.laps));
    const rows = drivers.map((d) => `<div class="stint-row"><span class="who">${d.position}. ${esc(d.driver)}</span><div class="bar">
      ${data.stints.filter((x) => x.car === d.car).map((x) => {
        const [cname, col] = COMPOUNDS[x.compound] ?? ['–', '#ccc'];
        const n = x.endLap - x.startLap + 1;
        return `<span style="left:${((x.startLap - 1) / total) * 100}%;width:${(Math.max(0, n) / total) * 100}%;--t:${col}" title="${cname}: vueltas ${x.startLap} a ${x.endLap}">${cname} · ${n}</span>`;
      }).join('')}</div></div>`).join('');
    return `${section('Estrategia', 'Cada barra es un juego de neumáticos; el número son las vueltas que duró.', `<div class="stints">${rows}</div>`)}
      ${section('Desgaste', 'Media de las cuatro ruedas al terminar cada vuelta.', split('<div data-chart="wear"></div>'))}`;
  }

  // ---------- Sucesos ----------
  function describe(e) {
    const d = e.data;
    switch (e.code) {
      case 'OVTK': return `${name(e.car)} adelanta a ${name(e.other)}`;
      case 'COLL': return `${name(e.car)} y ${name(e.other)}`;
      case 'SPTP': return `${name(e.car)}: ${d.speed.toFixed(1).replace('.', ',')} km/h${d.isOverallFastestInSession ? ' (récord)' : ''}`;
      case 'FTLP': return `${name(e.car)}: ${fmtMs(d.lapTime * 1000)}`;
      case 'SCAR': return `${SC_TYPE[d.safetyCarType] || 'Coche de seguridad'} ${SC_EVENT[d.eventType] ?? ''}`;
      case 'PENA': return `${name(e.car)}${e.other !== null ? ` (con ${name(e.other)})` : ''} · ${e.text ?? 'sanción'}${d.time && d.time !== 255 ? ` · ${d.time} s` : ''}`;
      case 'STLG': return `${d.numLights} luces`;
      default: return name(e.car);
    }
  }
  function events() {
    const codes = [...new Set(data.events.map((e) => e.code))];
    const rows = data.events.filter((e) => (s.eventFilter ? e.code === s.eventFilter : e.code !== 'STLG'))
      .map((e) => `<tr><td class="num">${e.lap}</td><td class="num">${fmtMs(e.time * 1000)}</td><td><b>${EVENT_NAMES[e.code] ?? esc(e.code)}</b></td><td>${esc(describe(e))}</td></tr>`);
    return `<div class="toolbar"><label>Mostrar <select data-d="eventFilter"><option value="">Todo</option>${codes.map((c) => `<option value="${c}" ${c === s.eventFilter ? 'selected' : ''}>${EVENT_NAMES[c] ?? c}</option>`).join('')}</select></label><span class="dim">${rows.length} sucesos</span></div>
      ${table(['Vuelta', 'Minuto', 'Suceso', 'Detalle'], rows, 'left')}`;
  }

  // ---------- Comparar vueltas ----------
  const lapPicker = (key, label, tone) => {
    const cur = s[key];
    const lapList = data.traces.filter((t) => t.car === cur.car);
    return `<div class="toolbar"><span class="swatch" style="background:${tone}"></span><label>${label} <select data-d="car" data-key="${key}">${key === 'b' ? '<option value="">Nadie</option>' : ''}${drivers.map((d) => `<option value="${d.car}" ${d.car === cur.car ? 'selected' : ''}>${esc(d.driver)}</option>`).join('')}</select></label>
      <label>Vuelta <select data-d="lap" data-key="${key}">${lapList.map((t) => `<option value="${t.lap}" ${t.lap === cur.lap ? 'selected' : ''}>${t.lap} (${fmtMs(lapsOf.get(cur.car)?.find((l) => l.lap === t.lap)?.time)})</option>`).join('')}</select></label></div>`;
  };
  const CHANNELS = [['speed', 'Velocidad', 'km/h', 300, {}], ['throttle', 'Acelerador', '%', 180, { yMin: 0, yMax: 100 }], ['brake', 'Freno', '%', 180, { yMin: 0, yMax: 100 }], ['gear', 'Marcha', '', 180, { yMin: 0, yMax: 8 }], ['steer', 'Volante', '%', 180, { yMin: -100, yMax: 100 }]];
  function telemetry() {
    if (!data.traces.length) return '<div class="empty">Esta sesión no guardó el detalle de cada vuelta.</div>';
    return `${lapPicker('a', 'Piloto', A_COLOR)}${lapPicker('b', 'Comparar con', B_COLOR)}
      <p class="hint">Pasa el puntero por cualquier gráfico: el mapa y el resto se mueven al mismo punto.</p>
      ${section('Trazada', '', '<div data-map></div>')}
      ${section('Diferencia de tiempo', 'Por encima de cero, el primer piloto va perdiendo; por debajo, va ganando.', '<div data-chart="delta"></div>')}
      ${CHANNELS.map(([k, t]) => section(t, '', `<div data-chart="${k}"></div>`)).join('')}`;
  }

  // ---------- Coches ----------
  function engine() {
    const x = data.damage.find((k) => k.car === player?.car);
    const cards = x ? `<div class="parts">${PARTS.map(([k, n]) => `<div class="part ${level(x[k])}"><span>${n}</span><b>${x[k]} %</b><i style="width:${Math.min(100, x[k])}%"></i></div>`).join('')}</div>
      ${x.engineBlown ? '<p class="out-text">Motor reventado.</p>' : ''}${x.engineSeized ? '<p class="out-text">Motor gripado.</p>' : ''}` : '';
    const rows = drivers.map((d) => {
      const c = data.damage.find((k) => k.car === d.car);
      return c ? `<tr class="${d.ai ? '' : 'human'}"><td class="driver">${esc(d.driver)}</td>${PARTS.map(([k]) => `<td class="num ${level(c[k])}">${c[k]}</td>`).join('')}</tr>` : '';
    });
    return section(`Desgaste del motor y la caja de ${esc(player?.driver ?? '')}`, 'Al terminar la sesión. En multijugador, quien no comparte sus datos aparece a cero.', `${cards}${table(['Piloto', ...PARTS.map(([, n]) => n)], rows)}`);
  }

  /** Ayudas usadas: las distintas combinaciones vistas en las vueltas. */
  function assistsOf(d) {
    const laps = (lapsOf.get(d.car) ?? []).filter((l) => l.assists);
    return Object.fromEntries(Object.entries(ASSISTS).map(([key, [, , sessionKey]]) => {
      let values = [...new Set(laps.map((l) => l.assists[key]).filter((v) => v !== undefined))];
      // sesiones guardadas antes de registrar las ayudas por vuelta
      if (!values.length && d.isPlayer && sessionKey) values = [data.info[sessionKey]];
      return [key, values];
    }));
  }
  function assists() {
    const rows = drivers.filter((d) => !d.ai || d.isPlayer).map((d) => {
      const used = assistsOf(d);
      return `<tr><td class="driver">${esc(d.driver)}</td>${Object.keys(ASSISTS).map((k) => `<td class="num">${used[k].map((v) => assistText(k, v)).join(' y ') || '–'}</td>`).join('')}</tr>`;
    });
    return section('Ayudas de conducción', 'De los demás jugadores el juego solo comparte tracción y ABS.', table(['Piloto', ...Object.values(ASSISTS).map(([n]) => n)], rows));
  }

  function cars() {
    const two = (a, b) => `${a} / ${b}`;
    const setupRows = data.setups.map((x) => `<tr><td class="driver">${esc(name(x.car))}</td><td class="num">${two(x.frontWing, x.rearWing)}</td><td class="num">${two(x.onThrottle, x.offThrottle)}</td>
      <td class="num">${two(x.frontCamber.toFixed(2), x.rearCamber.toFixed(2))}</td><td class="num">${two(x.frontToe.toFixed(2), x.rearToe.toFixed(2))}</td>
      <td class="num">${two(x.frontSuspension, x.rearSuspension)}</td><td class="num">${two(x.frontAntiRollBar, x.rearAntiRollBar)}</td><td class="num">${two(x.frontSuspensionHeight, x.rearSuspensionHeight)}</td>
      <td class="num">${two(x.brakePressure, x.brakeBias)}</td><td class="num">${two(x.frontLeftTyrePressure.toFixed(1), x.rearLeftTyrePressure.toFixed(1))}</td><td class="num">${x.fuelLoad.toFixed(1)}</td></tr>`);
    const pct = (v) => `<td class="num ${v > 30 ? 'out-text' : ''}">${Math.round(v)}</td>`;
    const damageRows = drivers.map((d) => {
      const x = data.damage.find((k) => k.car === d.car);
      return x ? `<tr><td class="driver">${esc(d.driver)}</td>${pct(x.frontLeftWingDamage)}${pct(x.frontRightWingDamage)}${pct(x.rearWingDamage)}${pct(x.floorDamage)}${pct(x.diffuserDamage)}${pct(x.sidepodDamage)}${pct(x.engineDamage)}${pct(x.gearBoxDamage)}${pct(Math.max(...x.tyresWear))}</tr>` : '';
    });
    return `${assists()}${engine()}
      ${section('Reglajes', 'Delante / detrás. En multijugador solo se ve el propio.', setupRows.length ? table(['Piloto', 'Alerones', 'Diferencial', 'Caída', 'Convergencia', 'Suspensión', 'Estabilizadoras', 'Altura', 'Freno y reparto', 'Presiones', 'Combustible'], setupRows) : '<p class="hint">El juego no envió reglajes.</p>')}
      ${section('Daños al final', 'En porcentaje.', table(['Piloto', 'Alerón izq.', 'Alerón der.', 'Alerón tras.', 'Suelo', 'Difusor', 'Pontón', 'Motor', 'Caja', 'Neumático peor'], damageRows))}`;
  }

  // ---------- Gráficos (necesitan el DOM ya insertado) ----------
  const chart = (k) => root.querySelector(`[data-chart="${k}"]`);
  const lapLabel = (v) => `Vuelta ${v}`;
  const chosen = () => drivers.filter((d) => s.selected.has(d.car));
  const series = (points) => chosen().map((d) => ({ name: d.driver, label: shortName(d.driver), color: color(d.car), points: points(d) }));

  function drawCharts() {
    if (s.tab === 'laps') {
      if (s.lapMode === 'time') {
        lineChart(chart('laps'), {
          label: 'Tiempos por vuelta', yTitle: 'Tiempo de vuelta (abajo, más rápido)', integerX: true, endLabels: true, bands: bands(), xFmt: lapLabel, yFmt: fmtMs,
          series: series((d) => lapsOf.get(d.car).filter((l) => l.time && (!s.clean || (l.lap > 1 && !l.pit))).map((l) => [l.lap, l.time, l.pit])),
        });
      } else {
        // tiempo acumulado de cada uno menos el del primero en esa vuelta
        const totals = new Map(drivers.map((d) => {
          let sum = 0; const m = new Map();
          for (const l of lapsOf.get(d.car)) { if (l.lap !== m.size + 1 || !l.time) break; sum += l.time; m.set(l.lap, sum); }
          return [d.car, m];
        }));
        const lead = new Map();
        for (const m of totals.values()) for (const [lap, t] of m) lead.set(lap, Math.min(lead.get(lap) ?? Infinity, t));
        lineChart(chart('laps'), {
          label: 'Distancia al líder', yTitle: 'Segundos por detrás del primero', integerX: true, endLabels: true, invertY: true, yMin: 0, bands: bands(), xFmt: lapLabel,
          yFmt: (v) => `${Math.round(v)} s`, tipFmt: (v) => (v ? `+${v.toFixed(3).replace('.', ',')} s` : 'Líder'),
          series: series((d) => lapsOf.get(d.car).filter((l) => totals.get(d.car).has(l.lap)).map((l) => [l.lap, (totals.get(d.car).get(l.lap) - lead.get(l.lap)) / 1000, l.pit])),
        });
      }
    } else if (s.tab === 'tyres') {
      lineChart(chart('wear'), {
        label: 'Desgaste de neumáticos', yTitle: 'Desgaste (%)', integerX: true, endLabels: true, xFmt: lapLabel, yMin: 0, yFmt: (v) => `${Math.round(v)}`,
        series: series((d) => lapsOf.get(d.car).filter((l) => l.wear !== null).map((l) => [l.lap, l.wear, l.pit])),
      });
    } else if (s.tab === 'positions') {
      lineChart(chart('positions'), {
        label: 'Posición por vuelta', yTitle: 'Puesto', height: 520, integerX: true, endLabels: true, invertY: true, yMin: 1, yMax: drivers.length, bands: bands(),
        xFmt: (v) => (v ? lapLabel(v) : 'Parrilla'), yFmt: (v) => `${Math.round(v)}º`,
        // todos en gris de fondo; los marcados, en su color
        series: drivers.map((d) => {
          const on = s.selected.has(d.car);
          return {
            name: d.driver, label: shortName(d.driver), color: on ? color(d.car) : '#A7A9B3', width: on ? 3 : 1.2, opacity: on ? 1 : 0.45,
            points: [[0, d.grid], ...lapsOf.get(d.car).filter((l) => l.position).map((l) => [l.lap, l.position, l.pit])],
          };
        }).sort((a, b) => a.width - b.width),
      });
    } else if (s.tab === 'telemetry' && data.traces.length) drawTraces();
  }

  const traceCache = new Map();
  const loadTrace = (sel) => {
    if (sel.car === null || sel.lap === undefined || sel.lap === null) return Promise.resolve(null);
    const key = `${sel.car}:${sel.lap}`;
    if (!traceCache.has(key)) traceCache.set(key, api.trace(session.id, sel.car, sel.lap));
    return traceCache.get(key);
  };
  async function drawTraces() {
    const sels = [{ ...s.a, color: A_COLOR }, { ...s.b, color: B_COLOR }];
    const traces = await Promise.all(sels.map(loadTrace));
    if (s.tab !== 'telemetry' || !chart('speed')) return;
    const laps = traces.map((t, i) => t && { name: `${name(sels[i].car)}, vuelta ${sels[i].lap}`, color: sels[i].color, points: toPoints(t) })
      .filter((l) => l && l.points.length > 1);

    const charts = [];
    let map = null;
    const sync = (d, from) => {
      for (const c of charts) if (c !== from) c.setCursor(d);
      if (from !== 'map') map?.set(d);
    };
    const add = (key, options) => {
      const handle = lineChart(chart(key), { markers: false, xFmt: (v) => `${v} m`, onHover: (d) => sync(d, handle), ...options });
      charts.push(handle);
    };

    const mapEl = root.querySelector('[data-map]');
    if (laps.length) map = mountTrackMap(mapEl, laps, { sector2: data.info.sector2LapDistanceStart, sector3: data.info.sector3LapDistanceStart, onMove: (d) => sync(d, 'map') });
    else mapEl.innerHTML = '<div class="empty">No hay datos de esta vuelta.</div>';

    if (laps.length === 2) {
      const delta = deltaSeries(laps[0].points, laps[1].points);
      add('delta', {
        label: 'Diferencia de tiempo', height: 240, yTitle: 'Segundos', yFmt: (v) => v.toFixed(2).replace('.', ','), tipFmt: fmtDelta,
        series: [
          { name: 'Referencia', color: B_COLOR, dash: true, silent: true, points: [[delta[0]?.[0] ?? 0, 0], [delta.at(-1)?.[0] ?? 1, 0]] },
          { name: laps[0].name, color: A_COLOR, points: delta },
        ],
      });
    } else chart('delta').innerHTML = '<div class="empty">Elige con quién comparar para ver la diferencia.</div>';

    for (const [field, label, unit, height, extra] of CHANNELS) {
      add(field, {
        label, height, yTitle: unit, yFmt: (v) => `${Math.round(v)}`, ...extra,
        series: traces.map((t, i) => t && ({
          name: `${name(sels[i].car)}, vuelta ${sels[i].lap}`, color: sels[i].color,
          points: t.samples.map((x) => [x[0], x[t.fields.indexOf(field)]]).sort((a, b) => a[0] - b[0]),
        })).filter(Boolean),
      });
    }
  }

  function positions() {
    return section('Carrera vuelta a vuelta', 'Marca pilotos para destacarlos. Los cuadrados son paradas en boxes.', split('<div data-chart="positions"></div>'));
  }

  function paint() {
    const body = { summary, laps, positions, tyres, events, telemetry, cars }[s.tab]();
    root.innerHTML = `
      <nav class="tabs sub-tabs">${TABS.filter(([id]) => tabs.includes(id)).map(([id, t]) => `<button class="tab ${s.tab === id ? 'on' : ''}" data-d="tab" data-tab="${id}">${t}</button>`).join('')}</nav>
      <div class="sheet pad">${body}</div>`;
    drawCharts();
  }

  root.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-d]');
    if (!el) return;
    const { d } = el.dataset;
    if (d === 'tab') { s.tab = el.dataset.tab; onTab?.(s.tab); }
    else if (d === 'lapMode') s.lapMode = el.dataset.mode;
    else if (d === 'toggle') { const car = +el.dataset.car; if (!s.selected.delete(car)) s.selected.add(car); }
    else if (d === 'preset') {
      const p = el.dataset.preset;
      s.selected = new Set(p === 'none' ? [] : p === 'all' ? drivers.map((x) => x.car) : podium);
    }
    paint();
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-d]');
    if (!el) return;
    e.stopPropagation();
    const { d, key } = el.dataset;
    if (d === 'clean') s.clean = el.checked;
    else if (d === 'lapDriver') s.lapDriver = +el.value;
    else if (d === 'eventFilter') s.eventFilter = el.value;
    else if (d === 'car') { const car = el.value === '' ? null : +el.value; s[key] = { car, lap: car === null ? null : bestLap(car) }; }
    else if (d === 'lap') s[key] = { ...s[key], lap: +el.value };
    paint();
  });

  try { paint(); } catch (err) { console.error(err); toast(err.message, 'error'); }
}
