import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../context'
import { load, save } from '../data'
import { Empty, Tabs } from '../components'
import { DriverTable, Evolution, TeamTable } from './Standings'
import type { Season } from '../types'

type Tab = 'standings' | 'teams' | 'chart'

export function useNewSeason() {
  const { seasons, ask, run } = useApp()
  return async () => {
    const name = await ask({ title: 'Nueva temporada', input: `Temporada ${seasons.length + 1}`, ok: 'Crear' })
    if (name) await run(async () => { const { id } = await api.createSeason(name); save('seasonId', id) })
  }
}

export function Seasons() {
  const { seasons, seasonId, data, setSeasonId, ask, run } = useApp()
  const newSeason = useNewSeason()
  const [tab, setTab] = useState<Tab>(() => load('seasonTab', 'standings'))

  const rename = async (s: Season) => {
    const name = await ask({ title: 'Cambiar el nombre', input: s.name, ok: 'Guardar' })
    if (name) await run(() => api.updateSeason(s.id, { name }))
  }
  const remove = async (s: Season) => {
    const ok = await ask({ title: `¿Eliminar "${s.name}"?`, message: 'Se borrarán todas sus carreras y resultados. No se puede deshacer.', ok: 'Eliminar', danger: true })
    if (ok !== null) await run(() => api.deleteSeason(s.id))
  }

  return (
    <>
      <div className="toolbar"><button className="btn primary" onClick={() => void newSeason()}>Nueva temporada</button></div>
      <div className="season-cards">
        {seasons.length === 0 && <Empty title="Aún no tienes temporadas" />}
        {seasons.map((s) => (
          <article key={s.id} className={`sheet season-card ${s.id === seasonId ? 'on' : ''}`}>
            <h3>{s.name}</h3>
            <span className="dim">{s.rounds} {s.rounds === 1 ? 'carrera' : 'carreras'}{s.id === seasonId ? ' · la que estás viendo' : ''}{s.finished ? ' · terminada' : ''}</span>
            <label className="points-system">Puntos
              <select value={s.pointsSystem} onChange={(e) => void run(() => api.updateSeason(s.id, { pointsSystem: e.target.value }))}>
                <option value="game">Los del juego</option>
                <option value="f1-2009">F1 2009 (10-8-6-5-4-3-2-1)</option>
              </select>
            </label>
            <div>
              {s.id !== seasonId && <button className="link" onClick={() => setSeasonId(s.id)}>Abrir</button>}
              <button className="link" onClick={() => void rename(s)}>Cambiar nombre</button>
              <button className="link" onClick={() => void run(() => api.updateSeason(s.id, { finished: !s.finished }))}>{s.finished ? 'Reabrir' : 'Marcar como terminada'}</button>
              <button className="link danger" onClick={() => void remove(s)}>Eliminar</button>
            </div>
          </article>
        ))}
      </div>
      {data && (
        <>
          <Tabs<Tab> value={tab} onChange={(t) => { setTab(t); save('seasonTab', t) }} tabs={[['standings', 'Clasificación'], ['teams', 'Constructores'], ['chart', 'Evolución']]} />
          {tab === 'standings' && <DriverTable st={data.standings} />}
          {tab === 'teams' && <TeamTable st={data.standings} />}
          {tab === 'chart' && <Evolution st={data.standings} />}
        </>
      )}
    </>
  )
}
