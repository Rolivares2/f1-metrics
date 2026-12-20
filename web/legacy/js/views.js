import { esc, teamColor } from './ui.js';
import { flag } from './flags.js';

const roundTitle = (r) => r.name || `Ronda ${r.number}`;
const fmtDate = (iso) => new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
const teamCell = (team) => `<td class="team"><span class="swatch" style="background:${teamColor(team)}"></span>${esc(team)}</td>`;
const rename = (name) => `<button class="link" data-action="rename-driver" data-driver="${esc(name)}" aria-label="Cambiar el nombre de ${esc(name)}">editar</button>`;

// ---------- Clasificación de pilotos ----------
function roundCell(d, i) {
  const c = d.cells[i];
  if (!c) return '<td class="rc dim">–</td>';
  const main = c.parts.find((p) => p.type === 'Carrera') ?? c.parts[0];
  const out = main.status !== 'FIN';
  const label = out ? main.status : `${main.type === 'Sprint' ? 'Sprint ' : ''}${main.pos}º`;
  const cls = out ? 'out' : main.pos <= 3 ? `p${main.pos}` : '';
  const title = c.parts.map((p) => `${p.type}: ${p.status === 'FIN' ? `${p.pos}º` : p.status}, salió ${p.grid}º, ${p.points} puntos`).join('\n');
  return `<td class="rc ${cls}" title="${esc(title)}"><b>${c.points}</b><small>${esc(label)}</small></td>`;
}

function leadersView(st) {
  const lead = st.drivers[0]?.total ?? 0;
  return `<div class="leaders">${st.drivers.slice(0, 3).map((d, i) => `<article class="leader">
    <span class="rank">${i + 1}</span><strong>${esc(d.name)}</strong>
    <div class="pts">${d.total}<small>${i ? `a ${lead - d.total} del líder` : 'puntos'}</small></div>
    <span>${esc(d.team)} · ${d.wins} ${d.wins === 1 ? 'victoria' : 'victorias'} · ${d.podiums} ${d.podiums === 1 ? 'podio' : 'podios'}</span>
  </article>`).join('')}</div>`;
}

export function standingsView(st) {
  if (!st.rounds.length) return emptyScoring();
  const lead = st.drivers[0]?.total ?? 0;
  const head = st.rounds.map((r) => `<th class="rc" title="${esc(roundTitle(r))}">${flag(r.name)}<small>R${r.number} ${esc(r.name.replace('GP de ', ''))}</small></th>`).join('');
  const rows = st.drivers.map((d) => `
    <tr class="${d.human ? 'human' : ''} ${d.rank === 1 ? 'p1' : ''}">
      <td class="pos">${d.rank}</td>
      <td class="driver">${esc(d.name)} ${rename(d.name)}</td>
      <td class="total">${d.total}</td>
      <td class="num">${d.rank === 1 ? '–' : `−${lead - d.total}`}</td>
      ${teamCell(d.team)}
      ${st.rounds.map((_, i) => roundCell(d, i)).join('')}
    </tr>`).join('');
  return `
    ${leadersView(st)}
    <div class="sheet scroll">
      <table class="tbl standings">
        <thead><tr><th class="pos">Pos.</th><th class="driver">Piloto</th><th class="total">Puntos</th><th class="num">Diferencia</th><th>Equipo</th>${head}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="hint">En cada carrera verás los puntos y el puesto de llegada. La marca dorada a la izquierda señala a los jugadores.</p>`;
}

// ---------- Constructores ----------
export function teamsView(st) {
  if (!st.rounds.length) return emptyScoring();
  const max = Math.max(1, ...st.teams.map((t) => t.total));
  const bars = st.teams.map((t) => `<div class="bar-row"><span class="who">${t.rank}. ${esc(t.name)}</span>
    <div class="track"><i style="width:${(t.total / max) * 100}%;background:${t.rank === 1 ? 'var(--primary)' : 'var(--carbon-2)'}"></i></div><span class="val">${t.total}</span></div>`).join('');
  const head = st.rounds.map((r) => `<th class="num" title="${esc(roundTitle(r))}">R${r.number}</th>`).join('');
  const rows = st.teams.map((t) => `<tr><td class="pos">${t.rank}</td>${teamCell(t.name)}
      ${t.points.map((p) => `<td class="num">${p || '–'}</td>`).join('')}<td class="total">${t.total}</td></tr>`).join('');
  return `
    <div class="sheet pad">
      <section class="section"><h3>Puntos por equipo</h3><div class="bars">${bars}</div></section>
      <section class="section"><h3>Carrera a carrera</h3><div class="scroll">
        <table class="tbl"><thead><tr><th class="pos">Pos.</th><th>Equipo</th>${head}<th class="total">Total</th></tr></thead><tbody>${rows}</tbody></table>
      </div></section>
    </div>`;
}

function emptyScoring() {
  return '<div class="empty sheet"><h3>Todavía no hay carreras con puntos</h3><p>Importa los resultados de una carrera o un sprint.</p></div>';
}

export function noSeasonView() {
  return `<div class="empty sheet"><h2>Empieza tu campeonato</h2>
    <p>Crea una temporada y añade tus carreras: desde los archivos del juego o automáticamente mientras corres.</p>
    <button class="btn primary" data-action="new-season">Crear temporada</button></div>`;
}

// ---------- Dashboard ----------
export function dashboardView(data) {
  const st = data.standings;
  if (!st.rounds.length) {
    return '<div class="empty sheet"><h3>Tu temporada está lista</h3><p>Añade un archivo de resultados o corre con la app abierta.</p></div>';
  }
  const sessions = data.rounds.flatMap((r) => r.sessions.map((s) => ({ ...s, round: r })))
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  const lastRace = [...sessions].reverse().find((s) => s.type === 'Carrera');
  const winner = lastRace?.results.find((r) => r.pos === 1);
  const [first, second] = st.drivers;
  const team = st.teams[0];
  const fact = (title, value, note, badge = '') => `<div class="sheet kpi"><h4>${title}</h4><b>${esc(value)}</b><span>${badge}${esc(note)}</span></div>`;
  const recent = sessions.slice(-5).reverse().map((s) => {
    const win = s.results.find((r) => r.pos === 1);
    return `<li>
      <div><b>${flag(s.round.name)}${esc(roundTitle(s.round))}</b><span>${esc(s.type)}${win ? ` · ganó ${esc(win.driver)}` : ''}</span></div>
      ${s.telemetry ? `<div><button class="link" data-action="open-laps" data-session="${s.id}">Vueltas</button><button class="link" data-action="open-detail" data-session="${s.id}">Analizar</button></div>` : '<a class="link" href="#sesiones/${s.id}">Resultados</a>'}
    </li>`;
  }).join('');
  return `
    <div class="kpis">
      ${fact('Líder del campeonato', first?.name ?? '–', first ? `${first.total} puntos${second ? `, ${first.total - second.total} de ventaja` : ''}` : '')}
      ${fact('Mejor equipo', team?.name ?? '–', team ? `${team.total} puntos` : '')}
      ${fact('Última carrera', winner?.driver ?? '–', lastRace ? roundTitle(lastRace.round) : '', flag(lastRace?.round.name))}
      ${fact('Carreras disputadas', String(st.rounds.length), data.season.name)}
    </div>
    ${leadersView(st)}
    <div class="dash-grid">
      <section class="sheet pad"><h3>Puntos de los cinco primeros</h3><div id="dash-chart"></div><a class="link" href="#temporadas">Ver clasificación completa</a></section>
      <section class="sheet pad"><h3>Últimas sesiones</h3><ul class="recent">${recent}</ul></section>
    </div>`;
}

// ---------- Temporadas ----------
export function seasonsView(seasons, activeId) {
  const cards = seasons.map((s) => `<article class="sheet season-card ${s.id === activeId ? 'on' : ''}">
      <h3>${esc(s.name)}</h3>
      <span class="dim">${s.rounds} ${s.rounds === 1 ? 'carrera' : 'carreras'}${s.id === activeId ? ' · la que estás viendo' : ''}${s.finished ? ' · terminada' : ''}</span>
      <div>
        ${s.id === activeId ? '' : `<button class="link" data-action="use-season" data-id="${s.id}">Abrir</button>`}
        <button class="link" data-action="rename-season" data-id="${s.id}">Cambiar nombre</button>
        <button class="link" data-action="finish-season" data-id="${s.id}">${s.finished ? 'Reabrir' : 'Marcar como terminada'}</button>
        <button class="link danger" data-action="delete-season" data-id="${s.id}">Eliminar</button>
      </div>
    </article>`).join('');
  return `<div class="toolbar"><button class="btn primary" data-action="new-season">Nueva temporada</button></div>
    <div class="season-cards">${cards || '<div class="empty sheet">Aún no tienes temporadas.</div>'}</div>`;
}

// ---------- Selector de sesión (Vueltas y Análisis) ----------
export const telemetrySessions = (data) => data.rounds.flatMap((r) => r.sessions.filter((s) => s.telemetry).map((s) => ({ id: s.id, type: s.type, playedAt: s.playedAt, round: r })));

export function sessionPicker(list, selected) {
  const rounds = [...new Set(list.map((s) => s.round))].reverse();
  const current = list.find((s) => s.id === selected)?.round;
  return `<div class="sheet session-picker">${flag(current?.name)}<label for="session-select">Sesión</label>
    <select id="session-select">${rounds.map((r) => `<optgroup label="${r.number ? `${r.number}. ` : ''}${esc(roundTitle(r))}">${list.filter((s) => s.round === r).map((s) =>
      `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(roundTitle(r))}, ${esc(s.type.toLowerCase())} (${esc(fmtDate(s.playedAt))})</option>`).join('')}</optgroup>`).join('')}</select></div>`;
}
// ---------- Estadísticas de mi piloto ----------
export function careerView(seasons, selected, names, me, t) {
  const fact = (title, value, note = '') => `<div class="fact"><h4>${title}</h4><b>${value}</b><span>${note}</span></div>`;
  return `<div class="sheet pad">
    <div class="toolbar">
      <label>Temporada <select id="stats-season">${seasons.map((s) => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="all" ${selected === 'all' ? 'selected' : ''}>Todas las temporadas</option></select></label>
      <label>Mi piloto <select id="me-select">${names.length ? names.map((n) => `<option ${n === me ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option value="">Sin jugadores</option>'}</select></label>
    </div>
    <div class="facts career">
      ${fact('Carreras disputadas', t.races)}
      ${fact('Victorias', t.wins)}
      ${fact('Podios', t.podiums)}
      ${fact('Poles', t.poles, 'Salidas desde el primer puesto')}
      ${fact('Vueltas rápidas', t.fastest)}
      ${fact('Títulos', t.titles, t.finishedSeasons ? `En ${t.finishedSeasons} ${t.finishedSeasons === 1 ? 'temporada terminada' : 'temporadas terminadas'}` : 'Marca la temporada como terminada en «Temporadas»')}
      ${fact('Puntos', t.points, 'Carreras y sprints')}
      ${fact('Posición media', t.avg === null ? '–' : t.avg.toFixed(1).replace('.', ','), 'En carreras terminadas')}
      ${fact('Retiros', t.retirements, 'Carreras y sprints')}
      ${fact('Victorias en sprint', t.sprintWins)}
    </div></div>`;
}
