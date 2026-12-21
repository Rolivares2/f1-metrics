// Ficha de una sesión, contada desde "mi piloto".
import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../context'
import { allSessions, BODY, fmtDate, fmtMs, median, modeName, myResult, num, pickMe, resolver, SESSION_TYPES, trackName, WEATHER } from '../data'
import { Chart, Empty, Fact, Flag, Section, Table, Tabs, Team } from '../components'
import { GP_2025 } from '../lib/calendar.js'
import { circuitName } from './Sessions'
import { Compound, engineParts, Gauges, SectorCell, SectorKey, SECTORS, useTelemetry, validMin } from './telemetry'
import type { Incident } from '../types'

type Tab = 'summary' | 'class' | 'laps' | 'tyres' | 'car' | 'incidents'
const SETUP: [string, [string, string, string?][]][] = [
  ['Aerodinámica', [['frontWing', 'Alerón delantero'], ['rearWing', 'Alerón trasero']]],
  ['Transmisión', [['onThrottle', 'Diferencial acelerando', '%'], ['offThrottle', 'Diferencial sin acelerar', '%']]],
  ['Geometría', [['frontCamber', 'Caída delantera', '°'], ['rearCamber', 'Caída trasera', '°'], ['frontToe', 'Convergencia delantera', '°'], ['rearToe', 'Convergencia trasera', '°']]],
  ['Suspensión', [['frontSuspension', 'Delantera'], ['rearSuspension', 'Trasera'], ['frontAntiRollBar', 'Estabilizadora del.'], ['rearAntiRollBar', 'Estabilizadora tras.'], ['frontSuspensionHeight', 'Altura delantera'], ['rearSuspensionHeight', 'Altura trasera']]],
  ['Frenos', [['brakePressure', 'Presión', '%'], ['brakeBias', 'Reparto delantero', '%'], ['engineBraking', 'Freno motor', '%']]],
  ['Neumáticos', [['frontLeftTyrePressure', 'Presión del. izq.', 'psi'], ['frontRightTyrePressure', 'Presión del. der.', 'psi'], ['rearLeftTyrePressure', 'Presión tras. izq.', 'psi'], ['rearRightTyrePressure', 'Presión tras. der.', 'psi'], ['fuelLoad', 'Combustible', 'kg']]],
]

export function SessionDetail({ id }: { id: number }) {
  const { data, me: chosen, ask, run } = useApp()
  const [tab, setTab] = useState<Tab>('summary')
  const [onlyMine, setOnlyMine] = useState(false)
  const s = data ? allSessions(data).find((x) => x.id === id) : undefined
  const loaded = useTelemetry(s?.telemetry ? id : null)

  if (!data || !s) return <Empty title="Esa sesión ya no existe"><a className="btn primary" href="#sesiones">Volver al listado</a></Empty>
  if (s.telemetry && !loaded) return <div className="empty">Cargando la sesión…</div>
  const tel = loaded?.tel
  const res = resolver(data.aliases)
  const mine = myResult(s, pickMe(data, chosen), res)
  const car = tel?.drivers.find((d) => mine && res(d.driver) === res(mine.driver))?.car
  const myLaps = tel?.laps.filter((l) => l.car === car) ?? []
  const myStints = tel?.stints.filter((x) => x.car === car) ?? []
  const timed = myLaps.filter((l) => l.time && !l.pit && (l.lap > 1 || s.type === 'Contrarreloj')).map((l) => l.time)
  const isMine = (i: Incident) => !!mine && res(i.driver) === res(mine.driver)

  const incidentTable = (list: Incident[]) => list.length ? (
    <Table head={['Vuelta', 'Piloto', 'Qué pasó', 'Sanción']}>
      {list.map((i, n) => <tr key={n} className={isMine(i) ? 'me' : ''}><td className="num">{i.lap}</td><td>{res(i.driver)}</td><td>{i.incident}</td><td>{i.penalty}</td></tr>)}
    </Table>
  ) : <p className="hint">Sin incidentes.</p>

  function summary() {
    if (!mine) return <div className="empty">Tu piloto no aparece en esta sesión. Cámbialo en «Mi piloto», en el listado.</div>
    const range = (values: number[]) => values.length ? (Math.min(...values) === Math.max(...values) ? `${values[0]} °C` : `${Math.min(...values)} a ${Math.max(...values)} °C`) : '–'
    const gain = mine.grid ? mine.grid - mine.pos : 0
    const best = tel?.laps.length ? validMin(tel.laps, 'time') : Math.min(...s!.results.map((r) => r.bestMs ?? Infinity))
    const points = s!.type === 'Carrera' || s!.type === 'Sprint'
    const gap = mine.bestMs && Number.isFinite(best) ? (mine.bestMs <= best ? 'La más rápida de la sesión' : `a ${num((mine.bestMs - best) / 1000, 3)} s de la más rápida`) : ''
    return (
      <>
        <div className="facts">
          <Fact title="Posición final" value={mine.status !== 'FIN' ? mine.status : s!.type === 'Clasificación' && mine.pos === 1 ? 'Pole' : `${mine.pos}º`} note={mine.grid ? `Salida ${mine.grid}º${gain ? `, ${gain > 0 ? 'ganaste' : 'perdiste'} ${Math.abs(gain)}` : ''}` : `de ${s!.results.length}`} />
          <Fact title="Puntos" value={points ? mine.points : '–'} note={points ? '' : 'Esta sesión no puntúa'} />
          <Fact title="Vueltas" value={tel ? myLaps.length : '–'} note={tel ? (tel.session.totalLaps > 1 ? `de ${tel.session.totalLaps}` : '') : 'El CSV no lo incluye'} />
          <Fact title="Mejor vuelta" value={mine.best || '–'} note={gap} />
          <Fact title="Piloto" value={res(mine.driver)} note={mine.team} />
          <Fact title="Clima" value={tel ? [...new Set(tel.weather.map((w) => WEATHER[w.weather]))].join(', luego ') : '–'}
            note={tel ? `Pista ${range(tel.weather.map((w) => w.trackTemp))}, aire ${range(tel.weather.map((w) => w.airTemp))}` : 'El CSV no lo incluye'} />
          <Fact title="Ritmo medio" value={timed.length ? fmtMs(median(timed)) : '–'} note={timed.length ? 'Vuelta típica, sin salida ni boxes' : ''} />
          <Fact title="Paradas" value={mine.stops} />
        </div>
        {myStints.length > 1 && (
          <Section title="Cambios de neumáticos">
            <ul className="plain">{myStints.slice(1).map((x, i) => <li key={x.stint}>Vuelta {myStints[i].endLap}: de <Compound id={myStints[i].compound} /> a <Compound id={x.compound} /></li>)}</ul>
          </Section>
        )}
        <Section title="Tus incidentes">{incidentTable(s!.incidents.filter(isMine))}</Section>
      </>
    )
  }

  const classification = () => (
    <Section title="Clasificación final">
      <Table head={['Pos.', 'Piloto', 'Equipo', 'Salida', 'Paradas', 'Mejor vuelta', 'Tiempo', 'Puntos']}>
        {s.results.map((r) => (
          <tr key={r.id} className={mine?.id === r.id ? 'me' : ''}>
            <td className="pos">{r.pos}</td><td className="driver">{res(r.driver)}</td><Team name={r.team} />
            <td className="num">{r.grid || '–'}</td><td className="num">{r.stops}</td><td className="num">{r.best || '–'}</td>
            <td className={`num ${r.status !== 'FIN' ? 'out-text' : ''}`}>{r.time || '–'}</td><td className="total">{r.points}</td>
          </tr>
        ))}
      </Table>
    </Section>
  )

  function laps() {
    if (!tel || !myLaps.length || !mine) return <div className="empty">No hay vueltas tuyas en esta sesión.</div>
    const own = Object.fromEntries(['time', ...SECTORS].map((k) => [k, validMin(myLaps, k as 'time')])) as Record<'time' | 's1' | 's2' | 's3', number>
    const all = Object.fromEntries(['time', ...SECTORS].map((k) => [k, validMin(tel.laps, k as 'time')])) as typeof own
    const ideal = SECTORS.every((k) => Number.isFinite(own[k])) ? own.s1 + own.s2 + own.s3 : 0
    const mid = median(timed)
    const spread = timed.length > 1 ? Math.sqrt(timed.reduce((a, v) => a + (v - mid) ** 2, 0) / timed.length) : 0
    const fastest = [...tel.drivers].filter((d) => d.bestMs && d.car !== car).sort((a, b) => a.bestMs - b.bestMs)[0]
    const points = (c: number) => tel.laps.filter((l) => l.car === c && l.time && (l.lap > 1 || s!.type === 'Contrarreloj')).map((l) => [l.lap, l.time, l.pit] as [number, number, number])
    const series = [{ name: res(mine.driver), color: '#0A84FF', width: 3, points: points(car!) }]
    if (fastest) series.push({ name: res(fastest.driver), color: '#5F7D8C', width: 2, points: points(fastest.car) })
    return (
      <>
        <Section title="Ritmo" hint="Tu tiempo en cada vuelta frente al piloto más rápido. Los cuadrados son paradas.">
          <div className="facts">
            <Fact title="Vuelta típica" value={timed.length ? fmtMs(mid) : '–'} />
            <Fact title="Regularidad" value={spread ? `±${num(spread / 1000, 3)} s` : '–'} note="Cuanto menor, más constante" />
            <Fact title="Vuelta ideal" value={ideal ? fmtMs(ideal) : '–'} note="Suma de tus mejores sectores" />
          </div>
          <Chart series={series} height={300} integerX xFmt={(v) => `Vuelta ${v}`} yFmt={fmtMs} yTitle="Tiempo de vuelta" label="Ritmo" />
        </Section>
        <Section title="Tus vueltas">
          <SectorKey />
          <Table head={['Vuelta', 'Sector 1', 'Sector 2', 'Sector 3', 'Tiempo', 'Puesto', 'Neumático', 'Desgaste']}>
            {myLaps.map((l) => (
              <tr key={l.lap}>
                <td className="pos">{l.lap}</td>
                {([...SECTORS, 'time'] as const).map((k) => <SectorCell key={k} lap={l} k={k} session={all[k]} own={own[k]} />)}
                <td className="num">{l.position ?? '–'}</td><td><Compound id={l.compound} /></td><td className="num">{l.wear === null ? '–' : `${num(l.wear)} %`}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <a className="btn" href="#vueltas">Comparar vueltas</a>
      </>
    )
  }

  function tyres() {
    if (!myStints.length) return <div className="empty">No hay datos de neumáticos.</div>
    return (
      <Section title="Tus juegos de neumáticos" hint="Cada fila es un juego; entre fila y fila hubo un cambio.">
        <Table head={['Tanda', 'Compuesto', 'Vueltas', 'Duración', 'Vuelta típica', 'Desgaste final']}>
          {myStints.map((x) => {
            const laps = myLaps.filter((l) => l.lap >= x.startLap && l.lap <= x.endLap)
            const clean = laps.filter((l) => l.time && !l.pit && l.lap > 1).map((l) => l.time)
            const wear = [...laps].reverse().find((l) => l.wear !== null)?.wear
            return (
              <tr key={x.stint}><td className="pos">{x.stint}</td><td><Compound id={x.compound} /></td><td className="num">{x.startLap} a {x.endLap}</td>
                <td className="num">{x.endLap - x.startLap + 1}</td><td className="num">{clean.length ? fmtMs(median(clean)) : '–'}</td>
                <td className="num">{wear === undefined || wear === null ? '–' : `${num(wear)} %`}</td></tr>
            )
          })}
        </Table>
      </Section>
    )
  }

  function carState() {
    const damage = tel?.damage.find((d) => d.car === car)
    const setup = tel?.setups.find((x) => x.car === car)
    return (
      <>
        {damage ? (
          <>
            <Section title="Estado del coche al terminar" hint="Porcentaje de daño."><Gauges parts={BODY.map(([k, label]) => [label, damage[k] as number])} /></Section>
            <Section title="Desgaste de neumáticos"><Gauges parts={[['Delantero izq.', damage.tyresWear[2]], ['Delantero der.', damage.tyresWear[3]], ['Trasero izq.', damage.tyresWear[0]], ['Trasero der.', damage.tyresWear[1]]]} /></Section>
            <Section title="Motor y caja de cambios" hint="Porcentaje de desgaste."><Gauges parts={engineParts(damage)} /></Section>
          </>
        ) : <p className="hint">No hay datos del estado del coche.</p>}
        <Section title="Reglaje">
          {setup ? (
            <div className="setup">{SETUP.map(([group, items]) => (
              <div key={group}><h4>{group}</h4><dl>{items.map(([k, label, unit]) => <div key={k} style={{ display: 'contents' }}><dt>{label}</dt><dd>{num(setup[k], 2)}{unit ? ` ${unit}` : ''}</dd></div>)}</dl></div>
            ))}</div>
          ) : <p className="hint">El juego no envió el reglaje de este coche.</p>}
        </Section>
      </>
    )
  }

  const incidents = () => (
    <Section title="Incidentes">
      <div className="toolbar"><label className="check"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />Solo los míos</label></div>
      {incidentTable(onlyMine ? s.incidents.filter(isMine) : s.incidents)}
    </Section>
  )

  const tabs: [Tab, string][] = [['summary', 'Resumen'], ['class', 'Clasificación'], ...(tel ? [['laps', 'Vueltas y ritmo'], ['tyres', 'Neumáticos'], ['car', 'Coche y reglaje']] as [Tab, string][] : []), ['incidents', 'Incidentes']]
  const views: Record<Tab, () => React.ReactNode> = { summary, class: classification, laps, tyres, car: carState, incidents }

  const changeGp = async () => {
    const name = await ask({ title: 'Gran Premio', input: s.round.name, options: GP_2025, ok: 'Guardar' })
    if (name !== null) await run(() => api.updateRound(s.round.id, { name }))
  }
  const remove = async () => {
    const ok = await ask({ title: '¿Eliminar la sesión?', message: 'Sus resultados dejarán de contar en la temporada.', ok: 'Eliminar', danger: true })
    if (ok === null) return
    location.hash = 'sesiones'
    await run(() => api.deleteSession(s.id))
  }

  return (
    <>
      <a className="link back" href="#sesiones">Volver al listado</a>
      <header className="session-hero sheet">
        <Flag name={trackName(s)} />
        <div><h2>{trackName(s)}</h2><span>{[circuitName(s), s.type, modeName(s), fmtDate(s.playedAt, 'long')].filter(Boolean).join(' · ')}</span></div>
      </header>
      <Tabs<Tab> tabs={tabs} value={tab} onChange={setTab} />
      <div className="sheet pad">{views[tab]()}</div>
      {!tel && <p className="hint">{loaded?.error ?? 'Esta sesión viene de un CSV. Vueltas, neumáticos, coche y clima solo existen en las capturadas mientras corres.'}</p>}
      <details className="edit sheet pad">
        <summary>Corregir datos de esta sesión</summary>
        <div className="toolbar">
          <label>Tipo <select value={s.type} onChange={(e) => void run(() => api.updateSession(s.id, { type: e.target.value }))}>{SESSION_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Carrera <select value={s.round.id} onChange={(e) => void run(() => api.updateSession(s.id, { roundId: +e.target.value }))}>
            {data.rounds.map((r) => <option key={r.id} value={r.id}>{r.number ? `${r.number}. ` : ''}{r.name || `Carrera ${r.number}`}</option>)}
          </select></label>
          {s.round.number > 0 && (
            <>
              <button className="link" onClick={() => void changeGp()}>Cambiar Gran Premio</button>
              <button className="link" onClick={() => void run(() => api.updateRound(s.round.id, { move: 'up' }))}>Mover antes</button>
              <button className="link" onClick={() => void run(() => api.updateRound(s.round.id, { move: 'down' }))}>Mover después</button>
            </>
          )}
          <button className="link danger" onClick={() => void remove()}>Eliminar sesión</button>
        </div>
      </details>
    </>
  )
}
