import { useApp } from '../context'
import { allSessions, roundName } from '../data'
import { Empty, Flag } from '../components'
import { Leaders, PointsChart } from './Standings'
import { useNewSeason } from './Seasons'

export function NoSeason() {
  const newSeason = useNewSeason()
  return (
    <Empty title="Empieza tu campeonato">
      <p>Crea una temporada y añade tus carreras: desde los archivos del juego o automáticamente mientras corres.</p>
      <button className="btn primary" onClick={() => void newSeason()}>Crear temporada</button>
    </Empty>
  )
}

/** Quién fue primero, dicho como corresponde a cada tipo de sesión. */
const leaderText = (type: string, driver: string) =>
  type === 'Clasificación' ? `pole de ${driver}` : type === 'Carrera' || type === 'Sprint' ? `ganó ${driver}` : `el más rápido, ${driver}`

export function Dashboard() {
  const { data } = useApp()
  if (!data) return <NoSeason />
  const st = data.standings
  if (!st.rounds.length) return <Empty title="Tu temporada está lista"><p>Añade un archivo de resultados o corre con la app abierta.</p></Empty>

  const sessions = allSessions(data).sort((a, b) => a.playedAt.localeCompare(b.playedAt))
  const lastRace = [...sessions].reverse().find((s) => s.type === 'Carrera')
  const winner = lastRace?.results.find((r) => r.pos === 1)
  const [first, second] = st.drivers
  const team = st.teams[0]
  const kpi = (title: string, value: string, note: React.ReactNode) => (
    <div className="sheet kpi"><h4>{title}</h4><b>{value}</b><span>{note}</span></div>
  )

  return (
    <>
      <div className="kpis">
        {kpi('Líder del campeonato', first?.name ?? '–', first && `${first.total} puntos${second ? `, ${first.total - second.total} de ventaja` : ''}`)}
        {kpi('Mejor equipo', team?.name ?? '–', team && `${team.total} puntos`)}
        {kpi('Última carrera', winner?.driver ?? '–', lastRace && <><Flag name={lastRace.round.name} />{roundName(lastRace.round)}</>)}
        {kpi('Carreras disputadas', String(st.rounds.length), data.season.name)}
      </div>
      <Leaders st={st} />
      <div className="dash-grid">
        <section className="sheet pad">
          <h3>Puntos de los cinco primeros</h3>
          <PointsChart st={st} names={st.drivers.slice(0, 5).map((d) => d.name)} mode="points" />
          <a className="link" href="#temporadas">Ver clasificación completa</a>
        </section>
        <section className="sheet pad">
          <h3>Últimas sesiones</h3>
          <ul className="recent">
            {sessions.slice(-5).reverse().map((s) => {
              const win = s.results.find((r) => r.pos === 1)
              return (
                <li key={s.id}>
                  <div><b><Flag name={s.round.name} />{roundName(s.round)}</b><span>{s.type}{win ? ` · ${leaderText(s.type, win.driver)}` : ''}</span></div>
                  <a className="link" href={`#sesiones/${s.id}`}>Ver</a>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </>
  )
}
