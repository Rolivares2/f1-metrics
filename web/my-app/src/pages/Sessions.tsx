import { useState } from 'react'
import { useApp } from '../context'
import { useDeleteSession } from '../useDeleteSession'
import { allSessions, fmtDate, modeName, myResult, pickMe, players, resolver, SESSION_TYPES, teamColor, trackName } from '../data'
import { Empty, Flag, Icon } from '../components'
import { GP_2025 } from '../lib/calendar.js'
import { NoSeason } from './Dashboard'
import type { FullSession } from '../data'
import type { Result } from '../types'

export const circuitName = (s: FullSession) => s.circuit || GP_2025.find((g) => g.value === trackName(s))?.label.split(' — ')[1] || ''

function ResultText({ s, r }: { s: FullSession; r?: Result }) {
  if (!r) return <span className="dim">No participaste</span>
  if (s.type === 'Contrarreloj') return <><b>{r.best}</b> <span className="dim">mejor vuelta</span></>
  if (r.status !== 'FIN') return <b className="out-text">{r.status}</b>
  const points = s.type === 'Carrera' || s.type === 'Sprint'
  return <><b className={`place p${r.pos <= 3 ? r.pos : 0}`}>{s.type === 'Clasificación' && r.pos === 1 ? 'Pole' : `${r.pos}º`}</b> <span className="dim">{points ? `${r.points} puntos` : r.best}</span></>
}

export function MePicker() {
  const { data, me, setMe } = useApp()
  if (!data) return null
  const names = players(data)
  return (
    <label>Mi piloto <select value={pickMe(data, me)} onChange={(e) => setMe(e.target.value)}>
      {names.length ? names.map((n) => <option key={n}>{n}</option>) : <option value="">Sin jugadores</option>}
    </select></label>
  )
}

export function Sessions() {
  const { data, me: chosen } = useApp()
  const [type, setType] = useState('')
  const [mode, setMode] = useState('')
  const deleteSession = useDeleteSession()
  if (!data) return <NoSeason />
  const all = allSessions(data).sort((a, b) => b.playedAt.localeCompare(a.playedAt))
  if (!all.length) return <Empty title="Todavía no hay sesiones"><p>Importa los resultados del juego o deja la app abierta mientras corres.</p></Empty>

  const me = pickMe(data, chosen)
  const res = resolver(data.aliases)
  const list = all.filter((s) => (!type || s.type === type) && (!mode || modeName(s) === mode))
  return (
    <>
      <div className="toolbar">
        <MePicker />
        <label>Sesión <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Todas</option>{SESSION_TYPES.filter((t) => all.some((s) => s.type === t)).map((t) => <option key={t}>{t}</option>)}
        </select></label>
        <label>Modalidad <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="">Todas</option>{[...new Set(all.map(modeName))].map((m) => <option key={m}>{m}</option>)}
        </select></label>
        <span className="dim end">{list.length} {list.length === 1 ? 'sesión' : 'sesiones'}</span>
      </div>
      <div className="sheet scroll">
        <table className="tbl sessions">
          <thead><tr><th>Pista</th><th>Sesión y modalidad</th><th>Mi equipo</th><th>Resultado</th><th>Fecha</th><th><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={6} className="dim">Ninguna sesión coincide con el filtro.</td></tr>}
            {list.map((s) => {
              const r = myResult(s, me, res)
              return (
                <tr key={s.id} className="clickable" onClick={() => { location.hash = `sesiones/${s.id}` }}>
                  <td><div className="track-cell"><Flag name={trackName(s)} /><div><a href={`#sesiones/${s.id}`}>{trackName(s)}</a><small>{circuitName(s)}</small></div></div></td>
                  <td className="two">{s.type}<small>{modeName(s)}</small></td>
                  <td className="team">{r ? <><span className="swatch" style={{ background: teamColor(r.team) }} />{r.team}</> : '–'}</td>
                  <td><ResultText s={s} r={r} /></td>
                  <td className="dim">{fmtDate(s.playedAt)}</td>
                  <td className="actions">
                    <button type="button" className="icon-button row-delete" title="Eliminar sesión" aria-label={`Eliminar la sesión ${trackName(s)}, ${s.type}`}
                      onClick={(e) => { e.stopPropagation(); void deleteSession(s) }}><Icon name="trash" /></button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
