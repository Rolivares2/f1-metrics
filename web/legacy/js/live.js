// Pestaña "En directo": estado de la conexión con el juego, ajustes y torre de tiempos.
import { esc, teamColor } from './ui.js';
import { compoundBadge } from './detail.js';
import { flag } from './flags.js';

const SESSION = ['', 'Libres 1', 'Libres 2', 'Libres 3', 'Libres cortos', 'Q1', 'Q2', 'Q3', 'Clasificación corta', 'Clasificación a una vuelta', 'Clasificación sprint 1', 'Clasificación sprint 2', 'Clasificación sprint 3', 'Clasificación sprint corta', 'Clasificación sprint a una vuelta', 'Carrera', 'Carrera 2', 'Carrera 3', 'Contrarreloj'];
const EVENT = { FTLP: 'Vuelta rápida', PENA: 'Sanción', RTMT: 'Abandono', SCAR: 'Coche de seguridad', RDFL: 'Bandera roja', CHQF: 'Bandera a cuadros', COLL: 'Colisión' };

/** Parte fija (no se redibuja cada segundo, para no cerrar los desplegables). */
export function mountLive(el, seasons) {
  el.innerHTML = `
    <div id="live-status"></div>
    <div class="sheet pad live-settings">
      <label>Guardar las carreras en
        <select data-live="activeSeason">${seasons.length ? seasons.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('') : '<option value="">una temporada nueva</option>'}</select>
      </label>
      <label class="check"><input type="checkbox" data-live="capture"> Conservar una copia completa de las 3 últimas sesiones</label>
    </div>
    <div id="live-board"></div>
    <details class="sheet pad help"><summary>Cómo conectar el juego</summary>
      <ol>
        <li>En F1 25 abre <b>Ajustes</b> y entra en <b>Configuración de telemetría</b>.</li>
        <li>Activa la <b>telemetría UDP</b> y elige el <b>formato 2025</b>.</li>
        <li>En dirección IP escribe <code>127.0.0.1</code> si juegas en este ordenador. Si juegas en consola u otro equipo, la dirección de este ordenador.</li>
        <li>Puerto <code>20777</code>, frecuencia 20 Hz.</li>
        <li>Deja esta página abierta: la carrera se guarda sola al llegar a los resultados.</li>
      </ol>
    </details>`;
}

export function updateLive(el, data) {
  if (!data || !el.querySelector('#live-status')) return;
  const sel = el.querySelector('[data-live=activeSeason]');
  if (document.activeElement !== sel && data.activeSeason) sel.value = data.activeSeason;
  el.querySelector('[data-live=capture]').checked = data.capture;

  const state = !data.listening ? ['off', 'No se puede escuchar al juego']
    : data.receiving ? ['on', 'Conectado con el juego']
      : ['wait', 'Esperando al juego'];
  el.querySelector('#live-status').innerHTML = `<div class="sheet status ${state[0]}"><b>${state[1]}</b>
    ${data.warning ? `<span class="warn-text">${esc(data.warning)}</span>` : ''}
    ${data.lastSaved ? `<span class="dim">Última guardada: ${esc(data.lastSaved.gp)}, ${esc(data.lastSaved.type.toLowerCase())}</span>` : ''}</div>`;

  const live = data.live;
  const board = el.querySelector('#live-board');
  if (!live?.session) { board.innerHTML = ''; return; }
  const s = live.session;
  const rows = live.cars.map((c) => `<tr class="${c.human ? 'human' : ''} ${c.out ? 'retired' : ''}">
    <td class="pos">${c.pos}</td><td class="driver">${esc(c.driver)}</td>
    <td class="team"><span class="swatch" style="background:${teamColor(c.team)}"></span>${esc(c.team)}</td>
    <td class="num">${c.lap}</td><td class="num">${c.gap || '–'}</td><td class="num">${c.last || '–'}</td><td class="num">${c.best || '–'}</td>
    <td>${c.compound ? compoundBadge(c.compound) : '–'} <span class="dim">${c.tyreAge ?? ''}</span></td><td class="num">${c.stops}${c.inPit ? ' (en boxes)' : ''}</td>
    <td class="num">${c.out ? 'Fuera' : c.penalties ? `+${c.penalties} s` : ''}</td></tr>`).join('');
  board.innerHTML = `<div class="sheet">
    <header class="round-head">${flag(s.gp)}<h3>${esc(s.gp)}, ${(SESSION[s.sessionType] ?? 'sesión').toLowerCase()}</h3>
      <span class="dim">${live.saved ? 'Guardada · ' : ''}${s.totalLaps > 1 ? `vuelta ${Math.min(live.cars[0]?.lap ?? 0, s.totalLaps)} de ${s.totalLaps} · ` : ''}pista ${s.trackTemp} °C, aire ${s.airTemp} °C</span>
      ${s.safetyCar ? '<span class="warn-text">Coche de seguridad en pista</span>' : ''}</header>
    <div class="scroll"><table class="tbl"><thead><tr><th class="pos">Pos.</th><th>Piloto</th><th>Equipo</th><th class="num">Vuelta</th><th class="num">Diferencia</th><th class="num">Última</th><th class="num">Mejor</th><th>Neumático</th><th class="num">Paradas</th><th class="num">Sanción</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${live.events.length ? `<ul class="feed">${live.events.map((e) => `<li><span class="dim">Vuelta ${e.lap}</span> ${EVENT[e.code] ?? e.code} ${esc(e.driver)}</li>`).join('')}</ul>` : ''}
  </div>`;
}
