import { api } from './api.js';
import { esc, toast, dialog } from './ui.js';
import { standingsView, teamsView, noSeasonView, dashboardView, seasonsView, sessionPicker, telemetrySessions, careerView } from './views.js';
import { careerStats } from './stats.js';
import { renderChart, PALETTE } from './chart.js';
import { GP_2025 } from './calendar.js';
import { mountDetail } from './detail.js';
import { mountLive, updateLive } from './live.js';
import { picker } from './picker.js';
import { icon } from './icons.js';
import { sessionsList, mountSession, players } from './sessions.js';

// Secciones de la barra lateral. La dirección (#vueltas, …) permite usar Atrás y recargar sin perderse.
const SECTIONS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', intro: 'Cómo va el campeonato, de un vistazo.' },
  { id: 'temporadas', label: 'Temporadas', icon: 'trophy', intro: 'Tus campeonatos y sus clasificaciones.' },
  { id: 'sesiones', label: 'Sesiones', icon: 'flag', intro: 'Resultados de cada Gran Premio.' },
  { id: 'vueltas', label: 'Vueltas', icon: 'timer', intro: 'Tiempos, sectores y comparación de vueltas.' },
  { id: 'analisis', label: 'Análisis de datos', icon: 'chart', intro: 'Tus números de la temporada y el análisis de cada sesión.' },
  { id: 'conexion', label: 'Conexión con el juego', icon: 'live', intro: 'Estado de la telemetría, ajustes y carrera en directo.' },
];
const SEASON_TABS = [['standings', 'Clasificación'], ['teams', 'Constructores'], ['chart', 'Evolución']];
const DETAIL_TABS = { vueltas: ['laps', 'telemetry'], analisis: ['summary', 'positions', 'tyres', 'events', 'cars'] };

const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
// "#sesiones/12" abre la ficha de la sesión 12
const route = () => {
  const [id, open] = location.hash.slice(1).split('/');
  return { section: SECTIONS.some((s) => s.id === id) ? id : 'dashboard', open: id === 'sesiones' && +open ? +open : null };
};

const state = {
  section: route().section,
  open: route().open, // sesión abierta en la sección Sesiones
  openTab: 'summary',
  filters: { type: '', mode: '' },
  me: store.get('me', ''),
  statsSeason: null, // id de temporada o 'all'; null = la que se está viendo
  seasons: [],
  seasonId: store.get('seasonId', null),
  seasonTab: store.get('seasonTab', 'standings'),
  mode: store.get('chartMode', 'points'),
  data: null, // { season, rounds, aliases, standings }
  selected: [], // nombres de pilotos del gráfico, en orden de selección
  sessionId: null, // sesión elegida en Vueltas y Análisis
  detailTab: {}, // pestaña abierta en cada una de esas secciones
  mounted: null, // para no redibujar un análisis que ya está en pantalla
  live: null,
};

const $ = (s) => document.querySelector(s);

// ---------- Carga ----------
async function loadSeasons() {
  state.seasons = await api.seasons();
  if (!state.seasons.some((s) => s.id === state.seasonId)) state.seasonId = state.seasons[0]?.id ?? null;
  store.set('seasonId', state.seasonId);
}

async function loadSeason() {
  if (state.seasonId == null) { state.data = null; return; }
  state.data = await api.season(state.seasonId);
  const st = state.data.standings;
  const names = new Set(st.drivers.map((d) => d.name));
  const saved = store.get(`sel:${state.seasonId}`, null);
  // mientras no se elija a mano, la selección sigue la clasificación
  state.selected = saved ? saved.filter((n) => names.has(n)) : defaultSelection(st);
}

function defaultSelection(st) {
  const top = st.drivers.slice(0, 5).map((d) => d.name);
  const humans = st.drivers.filter((d) => d.human).slice(0, 3).map((d) => d.name);
  return [...new Set([...top, ...humans])];
}

const saveSelection = () => store.set(`sel:${state.seasonId}`, state.selected);
// el color depende del orden de selección, así que no cambia al marcar otros pilotos
const colorsFor = (names) => new Map(names.map((n, i) => [n, { color: PALETTE[i % PALETTE.length], dash: i >= PALETTE.length }]));

// ---------- Render ----------
function renderChrome() {
  const sel = $('#season-select');
  sel.innerHTML = state.seasons.length
    ? state.seasons.map((s) => `<option value="${s.id}" ${s.id === state.seasonId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')
    : '<option>Aún no hay ninguna</option>';
  sel.disabled = state.seasonId == null;

  $('#side').innerHTML = SECTIONS.map((s) =>
    `<a class="side-item ${state.section === s.id ? 'on' : ''}" href="#${s.id}" ${state.section === s.id ? 'aria-current="page"' : ''}>${icon(s.icon)}<span>${s.label}</span></a>`).join('');

  const section = SECTIONS.find((s) => s.id === state.section);
  $('#page-title').textContent = section.label;
  $('#page-intro').textContent = section.intro;
  document.body.dataset.section = state.section;
  document.title = `${section.label} · F1 Metrics`;
  $('#drop').hidden = state.seasonId == null || !['dashboard', 'sesiones'].includes(state.section) || state.open != null;
  $('#import-log').hidden = $('#drop').hidden;
}

function seasonChart(view) {
  const st = state.data.standings;
  const colors = colorsFor(state.selected);
  const list = picker(
    st.drivers.map((d) => ({ name: d.name, value: d.total, color: colors.get(d.name)?.color, attrs: `data-action="toggle-driver" data-driver="${esc(d.name)}"` })),
    [['3', 'Primeros 3'], ['5', 'Primeros 5'], ['humans', 'Jugadores'], ['none', 'Ninguno']].map(([id, text]) => [text, `data-action="preset" data-preset="${id}"`]));
  const modes = [['points', 'Puntos'], ['gap', 'Distancia al líder'], ['rank', 'Posición']];
  view.innerHTML = `
    <div class="sheet pad">
      <div class="toolbar"><div class="segmented" role="group" aria-label="Qué mostrar">
        ${modes.map(([id, text]) => `<button class="${state.mode === id ? 'on' : ''}" data-action="mode" data-mode="${id}">${text}</button>`).join('')}
      </div></div>
      <div class="split">${list}<div><div id="chart"></div><p class="hint">Pasa el puntero sobre una línea para destacarla y comparar.</p></div></div>
    </div>`;
  renderChart($('#chart'), st, state.selected
    .map((n) => ({ driver: st.drivers.find((d) => d.name === n), ...colors.get(n) }))
    .filter((s) => s.driver), state.mode);
}

function renderDashboard(view) {
  view.innerHTML = state.data ? dashboardView(state.data) : noSeasonView();
  if (state.data) {
    const top = state.data.standings.drivers.slice(0, 5);
    if ($('#dash-chart')) renderChart($('#dash-chart'), state.data.standings, top.map((driver, i) => ({ driver, color: PALETTE[i] })), 'points');
  }
}

function renderConnection(view) {
  view.innerHTML = '<div id="live-area"></div>';
  mountLive($('#live-area'), state.seasons);
  updateLive($('#live-area'), state.live);
}

function renderSeasons(view) {
  view.innerHTML = `${seasonsView(state.seasons, state.seasonId)}
    ${state.data ? `<nav class="tabs" role="tablist">${SEASON_TABS.map(([id, label]) =>
      `<button role="tab" aria-selected="${state.seasonTab === id}" class="tab ${state.seasonTab === id ? 'on' : ''}" data-action="season-tab" data-tab="${id}">${label}</button>`).join('')}</nav>
    <div id="season-body"></div>` : ''}`;
  if (!state.data) return;
  const body = $('#season-body');
  const st = state.data.standings;
  if (state.seasonTab === 'chart') seasonChart(body);
  else body.innerHTML = state.seasonTab === 'teams' ? teamsView(st) : standingsView(st);
}

async function renderDetail(view) {
  const list = state.data ? telemetrySessions(state.data) : [];
  if (!list.length) {
    state.mounted = null;
    view.innerHTML = `<div class="empty sheet"><h3>Todavía no hay datos vuelta a vuelta</h3>
      <p>Aparecen cuando una sesión se captura mientras corres, con la app abierta. Los archivos CSV solo traen los resultados.</p>
      <a class="btn primary" href="#conexion">Cómo conectar el juego</a></div>`;
    return;
  }
  if (!list.some((s) => s.id === state.sessionId)) state.sessionId = list.at(-1).id;
  const section = state.section;
  const key = `${section}:${state.sessionId}`;
  if (state.mounted === key && view.querySelector('#detail-root')) return;
  state.mounted = key;
  view.innerHTML = `${sessionPicker(list, state.sessionId)}<div id="detail-root"><div class="empty">Cargando la sesión…</div></div>`;
  const data = await api.telemetry(state.sessionId);
  if (state.mounted !== key) return; // se cambió de sección mientras cargaba
  // contenedor nuevo en cada apertura: así no se acumulan manejadores
  const root = document.createElement('div');
  root.id = 'detail-root';
  $('#detail-root').replaceWith(root);
  mountDetail(root, data, {
    tabs: DETAIL_TABS[section], tab: state.detailTab[section],
    onTab: (tab) => { state.detailTab[section] = tab; },
  });
}

/** El piloto elegido como "yo"; si no está en la temporada, el que se deduce de los datos. */
function myName(data = state.data) {
  const names = data ? players(data) : [];
  return names.includes(state.me) ? state.me : names[0] ?? '';
}

async function renderSessions(view) {
  if (!state.data) { view.innerHTML = noSeasonView(); return; }
  if (state.open == null) { view.innerHTML = sessionsList(state.data, myName(), state.filters); return; }
  // contenedor nuevo en cada apertura: así no se acumulan manejadores
  const root = document.createElement('div');
  root.innerHTML = '<div class="empty">Cargando la sesión…</div>';
  view.replaceChildren(root);
  await mountSession(root, { data: state.data, sessionId: state.open, me: myName(), tab: state.openTab, onTab: (t) => { state.openTab = t; } });
}

async function renderAnalysis(view) {
  if (!view.querySelector('#career')) {
    view.innerHTML = '<div id="career"></div><section class="section"><h3>Análisis por sesión</h3><div id="session-analysis"></div></section>';
    state.mounted = null;
  }
  const box = view.querySelector('#career');
  if (!state.seasons.length) { box.innerHTML = noSeasonView(); return; }
  const selected = state.statsSeason ?? state.seasonId;
  const wanted = selected === 'all' ? state.seasons : state.seasons.filter((s) => s.id === selected);
  const loaded = await Promise.all(wanted.map(async (s) => ({ season: s, data: s.id === state.seasonId ? state.data : await api.season(s.id) })));
  const list = loaded.map(({ season, data }) => ({ data, finished: !!season.finished, me: myName(data) }));
  const names = [...new Set(loaded.flatMap(({ data }) => players(data)))];
  const me = names.includes(state.me) ? state.me : list[0]?.me ?? '';
  box.innerHTML = careerView(state.seasons, selected, names, me, careerStats(list));
  await renderDetail(view.querySelector('#session-analysis'));
}

async function renderView() {
  const view = $('#view');
  if (!['vueltas', 'analisis'].includes(state.section)) state.mounted = null;
  if (state.section === 'dashboard') renderDashboard(view);
  else if (state.section === 'conexion') renderConnection(view);
  else if (state.section === 'temporadas') renderSeasons(view);
  else if (state.section === 'sesiones') await renderSessions(view);
  else if (state.section === 'analisis') await renderAnalysis(view);
  else await renderDetail(view);
}

async function render() {
  renderChrome();
  try { await renderView(); } catch (e) { toast(e.message, 'error'); }
}

async function refresh() {
  try {
    await loadSeasons();
    await loadSeason();
    await render();
  } catch (e) { toast(e.message, 'error'); }
}

// ---------- Navegación ----------
const closeSide = () => document.body.classList.remove('side-open');
window.addEventListener('hashchange', () => {
  const next = route();
  if (next.open !== state.open) state.openTab = 'summary';
  state.section = next.section;
  state.open = next.open;
  closeSide();
  render();
  window.scrollTo(0, 0);
});

// ---------- En directo ----------
const events = new EventSource('/api/live/stream');
events.addEventListener('live', (e) => {
  state.live = JSON.parse(e.data);
  $('#live-dot').hidden = !state.live.receiving;
  if (state.section === 'conexion' && $('#live-area')) updateLive($('#live-area'), state.live);
});
events.addEventListener('saved', async (e) => {
  const saved = JSON.parse(e.data);
  toast(`Sesión guardada: ${saved.gp} · ${saved.type}${saved.roundNumber ? ` (carrera ${saved.roundNumber})` : ''}`, 'ok');
  if (state.seasonId == null) state.seasonId = saved.seasonId;
  await refresh();
});

// ---------- Importación ----------
const dateFromName = (name) => {
  const m = /(\d{2})(\d{2})(\d{4})_(\d{2})(\d{2})/.exec(name);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : null;
};

async function importFiles(fileList) {
  if (state.seasonId == null) { toast('Crea primero una temporada', 'error'); return; }
  const files = [...fileList].filter((f) => /\.csv$/i.test(f.name));
  const skipped = fileList.length - files.length;
  if (!files.length) { toast('Solo se admiten archivos .csv', 'error'); return; }
  // en orden cronológico, para que las sesiones se agrupen bien en rondas
  files.sort((a, b) => (dateFromName(a.name) ?? a.lastModified) - (dateFromName(b.name) ?? b.lastModified));

  const lines = [];
  const log = $('#import-log');
  const paint = () => { log.innerHTML = lines.join(''); };
  let imported = 0;
  for (const f of files) {
    try {
      const r = await api.importCsv(state.seasonId, { filename: f.name, lastModified: f.lastModified, content: await f.text() });
      if (r.status === 'imported') {
        imported++;
        lines.push(`<div class="ok"><b>${esc(f.name)}</b>: ${esc(r.type.toLowerCase())} añadida a la carrera ${r.roundNumber}</div>`);
      } else if (r.status === 'duplicate') {
        lines.push(`<div class="warn"><b>${esc(f.name)}</b>: ya estaba añadido</div>`);
      } else {
        lines.push(`<div class="err"><b>${esc(f.name)}</b>: ${esc(r.message)}</div>`);
      }
    } catch (e) {
      lines.push(`<div class="err"><b>${esc(f.name)}</b>: ${esc(e.message)}</div>`);
    }
    paint();
  }
  if (skipped) lines.push(`<div class="warn">${skipped} archivo(s) ignorados (no son .csv)</div>`);
  paint();
  if (imported) toast(`${imported} sesión(es) importada(s)`, 'ok');
  await refresh();
}

// ---------- Acciones ----------
async function act(action, el) {
  const d = el.dataset;
  const seasonOf = () => state.seasons.find((s) => s.id === (d.id ? +d.id : state.seasonId));
  switch (action) {
    case 'toggle-side': document.body.classList.toggle('side-open'); return;
    case 'season-tab': state.seasonTab = d.tab; store.set('seasonTab', d.tab); await render(); return;
    case 'use-season': state.seasonId = +d.id; store.set('seasonId', state.seasonId); state.sessionId = null; await refresh(); return;
    case 'open-session': location.hash = `sesiones/${d.session}`; return;
    case 'open-laps':
    case 'open-detail':
      state.sessionId = +d.session;
      location.hash = action === 'open-laps' ? 'vueltas' : 'analisis';
      return;
    case 'mode': state.mode = d.mode; store.set('chartMode', d.mode); await render(); return;
    case 'toggle-driver': {
      const i = state.selected.indexOf(d.driver);
      if (i >= 0) state.selected.splice(i, 1); else state.selected.push(d.driver);
      saveSelection(); await render(); return;
    }
    case 'preset': {
      const ds = state.data.standings.drivers;
      state.selected = d.preset === 'none' ? []
        : d.preset === 'humans' ? ds.filter((x) => x.human).map((x) => x.name)
        : ds.slice(0, +d.preset).map((x) => x.name);
      saveSelection(); await render(); return;
    }
    case 'new-season': {
      const name = await dialog({ title: 'Nueva temporada', input: `Temporada ${state.seasons.length + 1}`, ok: 'Crear' });
      if (!name) return;
      const { id } = await api.createSeason(name);
      state.seasonId = id; store.set('seasonId', id);
      await refresh(); return;
    }
    case 'finish-season': { const cur = seasonOf(); await api.finishSeason(cur.id, !cur.finished); await refresh(); return; }
    case 'rename-season': {
      const cur = seasonOf();
      const name = await dialog({ title: 'Cambiar el nombre', input: cur?.name ?? '', ok: 'Guardar' });
      if (!name) return;
      await api.renameSeason(cur.id, name); await refresh(); return;
    }
    case 'delete-season': {
      const cur = seasonOf();
      const ok = await dialog({ title: `¿Eliminar "${cur?.name}"?`, message: 'Se borrarán todas sus carreras, sesiones y resultados. No se puede deshacer.', ok: 'Eliminar', danger: true });
      if (!ok) return;
      await api.deleteSeason(cur.id);
      if (cur.id === state.seasonId) { state.seasonId = null; state.sessionId = null; }
      await refresh(); return;
    }
    case 'rename-driver': {
      const name = await dialog({
        title: 'Cambiar el nombre del piloto',
        message: 'Si pones el nombre de otro piloto, se unirán sus resultados (útil si un jugador aparece con varios nombres).',
        input: d.driver, ok: 'Guardar',
      });
      if (!name || name === d.driver) return;
      await api.setAlias(state.seasonId, d.driver, name);
      if (store.get(`sel:${state.seasonId}`, null)) {
        state.selected = state.selected.map((n) => (n === d.driver ? name : n));
        saveSelection();
      }
      await refresh(); return;
    }
    case 'rename-round': {
      const name = await dialog({ title: 'Gran Premio', input: d.name, options: GP_2025, ok: 'Guardar' });
      if (name === null) return;
      await api.updateRound(+d.round, { name }); await refresh(); return;
    }
    case 'move-round': await api.updateRound(+d.round, { move: d.dir }); await refresh(); return;
    case 'delete-round': {
      const ok = await dialog({ title: '¿Eliminar la carrera?', message: 'Se borrarán todas sus sesiones y los puntos asociados.', ok: 'Eliminar', danger: true });
      if (!ok) return;
      await api.deleteRound(+d.round); await refresh(); return;
    }
    case 'delete-session': {
      const ok = await dialog({ title: '¿Eliminar la sesión?', message: 'Sus resultados dejarán de contar en la temporada.', ok: 'Eliminar', danger: true });
      if (!ok) return;
      await api.deleteSession(+d.session);
      if (state.open === +d.session) { history.replaceState(null, '', '#sesiones'); state.open = null; }
      await refresh(); return;
    }
    default:
  }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || el.disabled) return;
  act(el.dataset.action, el).catch((err) => toast(err.message, 'error'));
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  try {
    if (el.dataset.live) {
      await api.liveSettings({ [el.dataset.live]: el.type === 'checkbox' ? el.checked : +el.value });
    } else if (el.id === 'season-select') {
      state.seasonId = +el.value; store.set('seasonId', state.seasonId);
      state.sessionId = null; state.mounted = null; state.statsSeason = null; $('#import-log').innerHTML = '';
      if (state.open != null) { history.replaceState(null, '', '#sesiones'); state.open = null; }
      await refresh();
    } else if (el.id === 'stats-season') {
      state.statsSeason = el.value === 'all' ? 'all' : +el.value; await render();
    } else if (el.id === 'me-select') {
      state.me = el.value; store.set('me', el.value); await render();
    } else if (el.dataset.filter) {
      state.filters[el.dataset.filter] = el.value; await render();
    } else if (el.id === 'session-select') {
      state.sessionId = +el.value;
      await render();
    } else if (el.dataset.action === 'set-type') {
      await api.updateSession(+el.dataset.session, { type: el.value }); await refresh();
    } else if (el.dataset.action === 'move-session') {
      await api.updateSession(+el.dataset.session, { roundId: +el.value }); await refresh();
    } else if (el.id === 'file-input') {
      await importFiles(el.files); el.value = '';
    }
  } catch (err) { toast(err.message, 'error'); await refresh(); }
});

// ---------- Arrastrar y soltar (en toda la ventana) ----------
let dragDepth = 0;
const isFileDrag = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault(); dragDepth++; $('#drag-overlay').hidden = false;
});
window.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
window.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; $('#drag-overlay').hidden = true; }
});
window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault(); dragDepth = 0; $('#drag-overlay').hidden = true;
  importFiles(e.dataTransfer.files).catch((err) => toast(err.message, 'error'));
});

refresh();
