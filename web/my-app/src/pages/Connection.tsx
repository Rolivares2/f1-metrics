// Estado de la conexión con el juego y torre de tiempos.
import { useContext } from 'react'
import { api } from '../api'
import { LiveContext, useApp } from '../context'
import { Flag, Team } from '../components'
import { Compound } from './telemetry'

const SESSION = ['', 'Libres 1', 'Libres 2', 'Libres 3', 'Libres cortos', 'Q1', 'Q2', 'Q3', 'Clasificación corta', 'Clasificación a una vuelta', 'Clasificación sprint 1', 'Clasificación sprint 2', 'Clasificación sprint 3', 'Clasificación sprint corta', 'Clasificación sprint a una vuelta', 'Carrera', 'Carrera 2', 'Carrera 3', 'Contrarreloj']
const EVENT: Record<string, string> = { FTLP: 'Vuelta rápida', PENA: 'Sanción', RTMT: 'Abandono', SCAR: 'Coche de seguridad', RDFL: 'Bandera roja', CHQF: 'Bandera a cuadros', COLL: 'Colisión' }

export function Connection() {
  const data = useContext(LiveContext)
  const { seasons, run } = useApp()
  if (!data) return <div className="empty">Conectando con la app…</div>
  const status = !data.listening ? ['off', 'No se puede escuchar al juego'] : data.receiving ? ['on', 'Conectado con el juego'] : ['wait', 'Esperando al juego']
  const live = data.live
  const s = live?.session

  return (
    <>
      <div className={`sheet status ${status[0]}`}>
        <b>{status[1]}</b>
        {data.warning && <span className="warn-text">{data.warning}</span>}
        {data.lastSaved && <span className="dim">Última guardada: {data.lastSaved.gp}, {data.lastSaved.type.toLowerCase()}</span>}
      </div>
      <div className="sheet pad live-settings">
        <label>Guardar las carreras en <select value={data.activeSeason ?? ''} onChange={(e) => void run(() => api.liveSettings({ activeSeason: +e.target.value }))}>
          {seasons.length ? seasons.map((x) => <option key={x.id} value={x.id}>{x.name}</option>) : <option value="">una temporada nueva</option>}
        </select></label>
        <label className="check"><input type="checkbox" checked={data.capture} onChange={(e) => void run(() => api.liveSettings({ capture: e.target.checked }))} />Conservar una copia completa de las 3 últimas sesiones</label>
      </div>
      {live && s && (
        <div id="live-board" className="sheet">
          <header className="round-head">
            <Flag name={s.gp} /><h3>{s.gp}, {(SESSION[s.sessionType] ?? 'sesión').toLowerCase()}</h3>
            <span className="dim">{live.saved ? 'Guardada · ' : ''}{s.totalLaps > 1 ? `vuelta ${Math.min(live.cars[0]?.lap ?? 0, s.totalLaps)} de ${s.totalLaps} · ` : ''}pista {s.trackTemp} °C, aire {s.airTemp} °C</span>
            {s.safetyCar > 0 && <span className="warn-text">Coche de seguridad en pista</span>}
          </header>
          <div className="scroll"><table className="tbl">
            <thead><tr><th className="pos">Pos.</th><th>Piloto</th><th>Equipo</th><th className="num">Vuelta</th><th className="num">Diferencia</th><th className="num">Última</th><th className="num">Mejor</th><th>Neumático</th><th className="num">Paradas</th><th className="num">Sanción</th></tr></thead>
            <tbody>{live.cars.map((c) => (
              <tr key={c.pos} className={`${c.human ? 'human' : ''} ${c.out ? 'retired' : ''}`}>
                <td className="pos">{c.pos}</td><td className="driver">{c.driver}</td><Team name={c.team} />
                <td className="num">{c.lap}</td><td className="num">{c.gap || '–'}</td><td className="num">{c.last || '–'}</td><td className="num">{c.best || '–'}</td>
                <td><Compound id={c.compound} /> <span className="dim">{c.tyreAge}</span></td><td className="num">{c.stops}{c.inPit ? ' (en boxes)' : ''}</td>
                <td className="num">{c.out ? 'Fuera' : c.penalties ? `+${c.penalties} s` : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {live.events.length > 0 && <ul className="feed">{live.events.map((e, i) => <li key={i}><span className="dim">Vuelta {e.lap}</span> {EVENT[e.code] ?? e.code} {e.driver}</li>)}</ul>}
        </div>
      )}
      <details className="sheet pad help">
        <summary>Cómo conectar el juego</summary>
        <ol>
          <li>En F1 25 abre <b>Ajustes</b> y entra en <b>Configuración de telemetría</b>.</li>
          <li>Activa la <b>telemetría UDP</b> y elige el <b>formato 2025</b>.</li>
          <li>En dirección IP escribe <code>127.0.0.1</code> si juegas en este ordenador; si no, la dirección de este ordenador.</li>
          <li>Puerto <code>20777</code>, frecuencia 20 Hz.</li>
          <li>Deja la app abierta: la carrera se guarda sola al llegar a los resultados.</li>
        </ol>
      </details>
    </>
  )
}
