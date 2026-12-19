// "Vueltas" y "Análisis de datos": análisis de cualquier sesión capturada y estadísticas de mi piloto.
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useApp } from '../context'
import { allSessions, fmtDate, fmtMs, num, PALETTE, pickMe, players, quantile, roundName, shortName, WEATHER, type FullSession } from '../data'
import { Chart, Empty, Fact, Flag, Picker, Section, Segmented, Table, Tabs } from '../components'
import { careerStats, type CareerStats } from '../lib/stats.js'
import { Compare } from './Compare'
import { Compound, compoundInfo, engineParts, Gauges, SectorCell, SectorKey, SECTORS, useTelemetry, validMin } from './telemetry'
import { NoSeason } from './Dashboard'
import type { RaceEvent, SeasonData, Telemetry, TelDriver } from '../types'

const EVENT_NAMES: Record<string, string> = {
  SSTA: 'Inicio de sesión', SEND: 'Fin de sesión', FTLP: 'Vuelta rápida', RTMT: 'Abandono', DRSE: 'DRS activado', DRSD: 'DRS desactivado',
  TMPT: 'Compañero en boxes', CHQF: 'Bandera a cuadros', RCWN: 'Ganador', PENA: 'Sanción', SPTP: 'Punto de velocidad', STLG: 'Semáforo',
  LGOT: 'Salida', DTSV: 'Drive through cumplido', SGSV: 'Stop & Go cumplido', FLBK: 'Flashback', RDFL: 'Bandera roja', OVTK: 'Adelantamiento',
  SCAR: 'Coche de seguridad', COLL: 'Colisión',
}
const ASSISTS: [string, string, string[]][] = [
  ['tc', 'Control de tracción', ['No', 'Medio', 'Máximo']], ['abs', 'ABS', ['No', 'Sí']], ['steer', 'Dirección asistida', ['No', 'Sí']],
  ['brake', 'Ayuda de frenada', ['No', 'Baja', 'Media', 'Alta']], ['gearbox', 'Cambio', ['–', 'Manual', 'Manual con sugerencia', 'Automático']],
  ['line', 'Trazada en pista', ['No', 'Solo curvas', 'Completa']], ['ers', 'ERS automático', ['No', 'Sí']], ['drs', 'DRS automático', ['No', 'Sí']],
]

/** Selector de sesión + telemetría cargada. */
function SessionPicker({ children }: { children: (tel: Telemetry, s: FullSession, player?: TelDriver) => React.ReactNode }) {
  const { data } = useApp()
  const list = data ? allSessions(data).filter((s) => s.telemetry) : []
  const [chosen, setChosen] = useState<number | null>(null)
  const current = list.find((s) => s.id === chosen) ?? [...list].sort((a, b) => a.playedAt.localeCompare(b.playedAt)).at(-1)
  const loaded = useTelemetry(current?.id ?? null)
  if (!current) {
    return (
      <Empty title="Todavía no hay datos vuelta a vuelta">
        <p>Aparecen cuando una sesión se captura mientras corres. Los archivos CSV solo traen los resultados.</p>
        <a className="btn primary" href="#conexion">Cómo conectar el juego</a>
      </Empty>
    )
  }
  const tel = loaded?.tel
  const player = tel?.drivers.find((d) => d.isPlayer) ?? tel?.drivers.find((d) => !d.ai) ?? tel?.drivers[0]
  return (
    <>
      <div className="sheet session-picker">
        <Flag name={current.round.name} />
        <label htmlFor="session-select">Sesión</label>
        <select id="session-select" value={current.id} onChange={(e) => setChosen(+e.target.value)}>
          {list.map((s) => <option key={s.id} value={s.id}>{roundName(s.round)}, {s.type.toLowerCase()} ({fmtDate(s.playedAt)})</option>)}
        </select>
      </div>
      {tel ? <div key={current.id}>{children(tel, current, player)}</div> : <div className="empty">{loaded?.error ?? 'Cargando la sesión…'}</div>}
    </>
  )
}

const colorOf = (tel: Telemetry, car: number) => PALETTE[tel.drivers.findIndex((d) => d.car === car) % PALETTE.length]

function useSelection(tel: Telemetry, player?: TelDriver) {
  const podium = [...new Set([...tel.drivers.slice(0, 3), player].flatMap((d) => (d ? [d.car] : [])))]
  const [selected, setSelected] = useState<number[]>(podium)
  const wrap = (children: React.ReactNode) => (
    <Picker
      items={tel.drivers.map((d) => ({ id: String(d.car), name: d.driver, value: `${d.position}º`, color: selected.includes(d.car) ? colorOf(tel, d.car) : undefined }))}
      actions={[['Podio', () => setSelected(podium)], ['Todos', () => setSelected(tel.drivers.map((d) => d.car))], ['Ninguno', () => setSelected([])]]}
      onToggle={(id) => setSelected(selected.includes(+id) ? selected.filter((c) => c !== +id) : [...selected, +id])}>
      {children}
    </Picker>
  )
  return { selected, wrap, drivers: tel.drivers.filter((d) => selected.includes(d.car)) }
}

/** Vueltas bajo coche de seguridad, para sombrearlas. */
function bands(tel: Telemetry) {
  const out: { from: number; to: number; label: string }[] = []
  let open: { from: number; label: string } | null = null
  for (const e of tel.events) {
    if (e.code !== 'SCAR' || e.data.safetyCarType === 3) continue
    if (e.data.eventType === 0) open = { from: e.lap, label: e.data.safetyCarType === 2 ? 'VSC' : 'SC' }
    else if (open && e.data.eventType >= 2) { out.push({ ...open, to: e.lap }); open = null }
  }
  if (open) out.push({ ...open, to: Math.max(...tel.drivers.map((d) => d.laps)) })
  return out
}

// ---------- Vueltas ----------
function LapsView({ tel, player }: { tel: Telemetry; player?: TelDriver }) {
  const sel = useSelection(tel, player)
  const [mode, setMode] = useState<'time' | 'gap'>('time')
  const [clean, setClean] = useState(true)
  const [driver, setDriver] = useState(player?.car ?? tel.drivers[0]?.car)
  const lapsOf = (car: number) => tel.laps.filter((l) => l.car === car)
  const best = { time: validMin(tel.laps, 'time'), s1: validMin(tel.laps, 's1'), s2: validMin(tel.laps, 's2'), s3: validMin(tel.laps, 's3') }
  const list = lapsOf(driver)
  const own = { time: validMin(list, 'time'), s1: validMin(list, 's1'), s2: validMin(list, 's2'), s3: validMin(list, 's3') }

  // tiempo acumulado de cada uno menos el del primero en esa vuelta
  const totals = new Map(tel.drivers.map((d) => {
    let sum = 0
    const m = new Map<number, number>()
    for (const l of lapsOf(d.car)) { if (l.lap !== m.size + 1 || !l.time) break; sum += l.time; m.set(l.lap, sum) }
    return [d.car, m]
  }))
  const lead = new Map<number, number>()
  for (const m of totals.values()) for (const [lap, t] of m) lead.set(lap, Math.min(lead.get(lap) ?? Infinity, t))

  const series = sel.drivers.map((d) => ({
    name: d.driver, label: shortName(d.driver), color: colorOf(tel, d.car),
    points: mode === 'time'
      ? lapsOf(d.car).filter((l) => l.time && (!clean || (l.lap > 1 && !l.pit))).map((l) => [l.lap, l.time, l.pit] as [number, number, number])
      : lapsOf(d.car).filter((l) => totals.get(d.car)!.has(l.lap)).map((l) => [l.lap, (totals.get(d.car)!.get(l.lap)! - lead.get(l.lap)!) / 1000, l.pit] as [number, number, number]),
  }))

  const gaps = tel.drivers.map((d) => {
    const values = SECTORS.map((k) => validMin(lapsOf(d.car), k) - best[k])
    return { d, values, total: values.reduce((a, v) => a + v, 0) }
  }).filter((x) => Number.isFinite(x.total)).sort((a, b) => a.total - b.total)
  const max = Math.max(1, ...gaps.map((x) => x.total))
  const tones = ['var(--primary)', 'var(--carbon-2)', 'var(--steel)']

  return (
    <>
      <Section title="Ritmo vuelta a vuelta">
        {sel.wrap(
          <>
            <div className="toolbar">
              <Segmented value={mode} onChange={setMode} options={[['time', 'Tiempo de cada vuelta'], ['gap', 'Distancia al líder']]} />
              {mode === 'time' && <label className="check end"><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />Sin salida ni paradas</label>}
            </div>
            {mode === 'time'
              ? <Chart series={series} integerX endLabels bands={bands(tel)} xFmt={(v) => `Vuelta ${v}`} yFmt={fmtMs} yTitle="Tiempo de vuelta (abajo, más rápido)" />
              : <Chart series={series} integerX endLabels invertY yMin={0} bands={bands(tel)} xFmt={(v) => `Vuelta ${v}`} yTitle="Segundos por detrás del primero"
                  yFmt={(v) => `${Math.round(v)} s`} tipFmt={(v) => (v ? `+${v.toFixed(3).replace('.', ',')} s` : 'Líder')} />}
            <p className="hint">Los cuadrados marcan paradas en boxes; las franjas, coche de seguridad.</p>
          </>,
        )}
      </Section>
      <Section title="Sectores">
        <div className="toolbar"><label>Piloto <select value={driver} onChange={(e) => setDriver(+e.target.value)}>{tel.drivers.map((d) => <option key={d.car} value={d.car}>{d.driver}</option>)}</select></label></div>
        <SectorKey />
        <Table head={['Vuelta', 'Sector 1', 'Sector 2', 'Sector 3', 'Tiempo', 'Puesto', 'Neumático', 'Desgaste', 'Combustible', 'Energía', 'Km/h máx.', '']}>
          {list.map((l) => (
            <tr key={l.lap}>
              <td className="pos">{l.lap}</td>
              {([...SECTORS, 'time'] as const).map((k) => <SectorCell key={k} lap={l} k={k} session={best[k]} own={own[k]} />)}
              <td className="num">{l.position ?? '–'}</td><td><Compound id={l.compound} /> <span className="dim">{l.tyreAge}</span></td>
              <td className="num">{l.wear === null ? '–' : `${num(l.wear)} %`}</td><td className="num">{l.fuel === null ? '–' : `${num(l.fuel, 2)} kg`}</td>
              <td className="num">{l.ers === null ? '–' : `${num(l.ers / 1e6, 2)} MJ`}</td><td className="num">{l.topSpeed ?? '–'}</td><td className="num">{l.pit ? 'Boxes' : ''}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Dónde se pierde el tiempo" hint="Diferencia entre el mejor sector de cada piloto y el mejor de la sesión.">
        <div className="key">{tones.map((t, i) => <span key={t}><i style={{ background: t }} />Sector {i + 1}</span>)}</div>
        <div className="bars">
          {gaps.map((x) => (
            <div key={x.d.car} className="bar-row"><span className="who">{x.d.driver}</span>
              <div className="track">{x.values.map((g, i) => <i key={i} style={{ width: `${(g / max) * 100}%`, background: tones[i] }} />)}</div>
              <span className="val">+{(x.total / 1000).toFixed(3).replace('.', ',')}</span></div>
          ))}
        </div>
      </Section>
    </>
  )
}

export function Laps() {
  const { data } = useApp()
  const [tab, setTab] = useState<'laps' | 'compare'>('laps')
  if (!data) return <NoSeason />
  return (
    <SessionPicker>
      {(tel, s, player) => (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[['laps', 'Vueltas'], ['compare', 'Comparar vueltas']]} />
          <div className="sheet pad">{tab === 'laps' ? <LapsView tel={tel} player={player} /> : <Compare sessionId={s.id} tel={tel} player={player} />}</div>
        </>
      )}
    </SessionPicker>
  )
}

// ---------- Análisis por sesión ----------
type Tab = 'summary' | 'positions' | 'tyres' | 'events' | 'cars'

function AnalysisView({ tel, player, tab }: { tel: Telemetry; player?: TelDriver; tab: Tab }) {
  const sel = useSelection(tel, player)
  const [filter, setFilter] = useState('')
  const name = (car: number | null) => tel.drivers.find((d) => d.car === car)?.driver ?? (car === null ? '' : `Coche ${car + 1}`)
  const lapsOf = (car: number) => tel.laps.filter((l) => l.car === car)

  if (tab === 'summary') {
    const speeds = [...tel.events.filter((e) => e.code === 'SPTP').map((e) => ({ car: e.car!, v: e.data.speed })), ...tel.laps.flatMap((l) => (l.topSpeed ? [{ car: l.car, v: l.topSpeed }] : []))].sort((a, b) => b.v - a.v)
    const bestCar = [...tel.drivers].filter((d) => d.bestMs).sort((a, b) => a.bestMs - b.bestMs)[0]
    const stats = tel.drivers.map((d) => {
      const clean = lapsOf(d.car).filter((l) => l.time && !l.pit && l.lap > 1).map((l) => l.time).sort((a, b) => a - b)
      const bests = SECTORS.map((k) => validMin(lapsOf(d.car), k))
      return { d, clean, mid: quantile(clean, 0.5), ideal: bests.every(Number.isFinite) ? bests.reduce((a, v) => a + v, 0) : 0 }
    })
    const paced = stats.filter((x) => x.clean.length >= 3).sort((a, b) => a.mid - b.mid)
    const lo = Math.min(...paced.map((x) => x.clean[0]))
    const hi = Math.max(...paced.map((x) => quantile(x.clean, 0.9)))
    const at = (v: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo || 1)) * 100))
    return (
      <>
        <div className="facts">
          <Fact title="Vuelta rápida" value={bestCar ? fmtMs(bestCar.bestMs) : '–'} note={bestCar?.driver} />
          <Fact title="Velocidad máxima" value={speeds[0] ? `${Math.round(speeds[0].v)} km/h` : '–'} note={speeds[0] && name(speeds[0].car)} />
          <Fact title="Tiempo" value={[...new Set(tel.weather.map((w) => WEATHER[w.weather]))].join(', luego ') || '–'} />
          <Fact title="Circuito" value={tel.session.circuit || tel.session.gp} note={`${num(tel.session.trackLength / 1000, 3)} km, ${tel.session.totalLaps} vueltas, IA ${tel.session.aiDifficulty}`} />
          <Fact title="Coche de seguridad" value={`${(tel.info.numSafetyCarPeriods ?? 0) + (tel.info.numVirtualSafetyCarPeriods ?? 0)} veces`} note={`${tel.info.numRedFlagPeriods ?? 0} banderas rojas`} />
        </div>
        {paced.length > 0 && (
          <Section title="Ritmo de carrera" hint="Cuanto más a la izquierda, más rápido; cuanto más estrecha la caja, más regular. Sin la primera vuelta ni las de boxes.">
            <div className="bars">
              {paced.map((x) => {
                const [q1, q3, p90] = [quantile(x.clean, 0.25), quantile(x.clean, 0.75), quantile(x.clean, 0.9)]
                return (
                  <div key={x.d.car} className="bar-row box-row"><span className="who">{x.d.driver}</span>
                    <div className="track">
                      <span className="whisker" style={{ left: `${at(x.clean[0])}%`, width: `${at(p90) - at(x.clean[0])}%` }} />
                      <span className="box" style={{ left: `${at(q1)}%`, width: `${Math.max(0.6, at(q3) - at(q1))}%` }} />
                      <span className="median" style={{ left: `${at(x.mid)}%` }} />
                    </div><span className="val">{fmtMs(x.mid)}</span></div>
                )
              })}
            </div>
          </Section>
        )}
        <Section title="Todos los pilotos" hint="La vuelta ideal suma los tres mejores sectores.">
          <Table head={['Pos.', 'Piloto', 'Salida', 'Vueltas', 'Mejor vuelta', 'Vuelta ideal', 'Adelantó / le adelantaron', 'Sanción', 'Puntos']}>
            {stats.map(({ d, ideal }) => (
              <tr key={d.car} className={d.ai ? '' : 'human'}>
                <td className="pos">{d.position}</td><td className="driver">{d.driver}</td><td className="num">{d.grid || '–'}</td><td className="num">{d.laps}</td>
                <td className="num">{fmtMs(d.bestMs)}</td><td className="num">{fmtMs(ideal)}</td>
                <td className="num"><span className="up">{tel.events.filter((e) => e.code === 'OVTK' && e.car === d.car).length}</span> / <span className="down">{tel.events.filter((e) => e.code === 'OVTK' && e.other === d.car).length}</span></td>
                <td className="num">{d.penaltySecs ? `${d.penaltySecs} s` : '–'}</td><td className="total">{d.points}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </>
    )
  }

  if (tab === 'positions') {
    const series = tel.drivers.map((d) => {
      const on = sel.selected.includes(d.car)
      return {
        name: d.driver, label: shortName(d.driver), color: on ? colorOf(tel, d.car) : '#A7A9B3', width: on ? 3 : 1.2, opacity: on ? 1 : 0.45,
        points: [[0, d.grid], ...lapsOf(d.car).filter((l) => l.position).map((l) => [l.lap, l.position!, l.pit])] as [number, number][],
      }
    }).sort((a, b) => a.width - b.width)
    return (
      <Section title="Carrera vuelta a vuelta" hint="Marca pilotos para destacarlos. Los cuadrados son paradas en boxes.">
        {sel.wrap(<Chart series={series} height={520} integerX endLabels invertY yMin={1} yMax={tel.drivers.length} bands={bands(tel)} yTitle="Puesto" xFmt={(v) => (v ? `Vuelta ${v}` : 'Parrilla')} yFmt={(v) => `${Math.round(v)}º`} />)}
      </Section>
    )
  }

  if (tab === 'tyres') {
    const total = Math.max(1, ...tel.drivers.map((d) => d.laps))
    return (
      <>
        <Section title="Estrategia" hint="Cada barra es un juego de neumáticos; el número son las vueltas que duró.">
          <div className="stints">
            {tel.drivers.map((d) => (
              <div key={d.car} className="stint-row"><span className="who">{d.position}. {d.driver}</span>
                <div className="bar">{tel.stints.filter((x) => x.car === d.car).map((x) => {
                  const [cname, color] = compoundInfo(x.compound)
                  const n = x.endLap - x.startLap + 1
                  return <span key={x.stint} title={`${cname}: vueltas ${x.startLap} a ${x.endLap}`} style={{ left: `${((x.startLap - 1) / total) * 100}%`, width: `${(Math.max(0, n) / total) * 100}%`, '--t': color } as React.CSSProperties}>{cname} · {n}</span>
                })}</div>
              </div>
            ))}
          </div>
        </Section>
        <Section title="Desgaste" hint="Media de las cuatro ruedas al terminar cada vuelta.">
          {sel.wrap(<Chart integerX endLabels yMin={0} yTitle="Desgaste (%)" xFmt={(v) => `Vuelta ${v}`} yFmt={(v) => `${Math.round(v)}`}
            series={sel.drivers.map((d) => ({ name: d.driver, label: shortName(d.driver), color: colorOf(tel, d.car), points: lapsOf(d.car).filter((l) => l.wear !== null).map((l) => [l.lap, l.wear!] as [number, number]) }))} />)}
        </Section>
      </>
    )
  }

  if (tab === 'events') {
    const describe = (e: RaceEvent) => {
      if (e.code === 'OVTK') return `${name(e.car)} adelanta a ${name(e.other)}`
      if (e.code === 'COLL') return `${name(e.car)} y ${name(e.other)}`
      if (e.code === 'SPTP') return `${name(e.car)}: ${num(e.data.speed)} km/h`
      if (e.code === 'FTLP') return `${name(e.car)}: ${fmtMs(e.data.lapTime * 1000)}`
      if (e.code === 'PENA') return `${name(e.car)} · ${e.text ?? 'sanción'}`
      if (e.code === 'STLG') return `${e.data.numLights} luces`
      return name(e.car)
    }
    const codes = [...new Set(tel.events.map((e) => e.code))]
    const list = tel.events.filter((e) => (filter ? e.code === filter : e.code !== 'STLG'))
    return (
      <>
        <div className="toolbar"><label>Mostrar <select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">Todo</option>{codes.map((c) => <option key={c} value={c}>{EVENT_NAMES[c] ?? c}</option>)}</select></label><span className="dim">{list.length} sucesos</span></div>
        <Table head={['Vuelta', 'Minuto', 'Suceso', 'Detalle']} className="left">
          {list.map((e, i) => <tr key={i}><td className="num">{e.lap}</td><td className="num">{fmtMs(e.time * 1000)}</td><td><b>{EVENT_NAMES[e.code] ?? e.code}</b></td><td>{describe(e)}</td></tr>)}
        </Table>
      </>
    )
  }

  const damage = tel.damage.find((d) => d.car === player?.car)
  const humans = tel.drivers.filter((d) => !d.ai || d.isPlayer)
  return (
    <>
      <Section title="Ayudas de conducción" hint="De los demás jugadores el juego solo comparte tracción y ABS.">
        <Table head={['Piloto', ...ASSISTS.map(([, label]) => label)]}>
          {humans.map((d) => (
            <tr key={d.car}><td className="driver">{d.driver}</td>
              {ASSISTS.map(([key, , texts]) => <td key={key} className="num">{[...new Set(lapsOf(d.car).flatMap((l) => (l.assists?.[key] === undefined ? [] : [texts[l.assists[key]]])))].join(' y ') || '–'}</td>)}
            </tr>
          ))}
        </Table>
      </Section>
      {damage && <Section title={`Desgaste del motor y la caja de ${player?.driver ?? ''}`}><Gauges parts={engineParts(damage)} /></Section>}
      <Section title="Daños al final" hint="En porcentaje.">
        <Table head={['Piloto', 'Alerón izq.', 'Alerón der.', 'Alerón tras.', 'Suelo', 'Difusor', 'Pontón', 'Motor', 'Caja']}>
          {tel.drivers.map((d) => {
            const x = tel.damage.find((k) => k.car === d.car)
            return x && <tr key={d.car}><td className="driver">{d.driver}</td>{['frontLeftWingDamage', 'frontRightWingDamage', 'rearWingDamage', 'floorDamage', 'diffuserDamage', 'sidepodDamage', 'engineDamage', 'gearBoxDamage'].map((k) => <td key={k} className={`num ${(x[k] as number) > 30 ? 'out-text' : ''}`}>{x[k] as number}</td>)}</tr>
          })}
        </Table>
      </Section>
    </>
  )
}

// ---------- Estadísticas de mi piloto ----------
function Career() {
  const { data, seasons, seasonId, me: chosen, setMe } = useApp()
  const [scope, setScope] = useState<number | 'all' | null>(null)
  const [result, setResult] = useState<{ stats: CareerStats; names: string[]; me: string } | null>(null)
  const selected = scope ?? seasonId

  useEffect(() => {
    let alive = true
    const wanted = selected === 'all' ? seasons : seasons.filter((s) => s.id === selected)
    Promise.all(wanted.map(async (season) => ({ season, data: season.id === seasonId && data ? data : await api.season(season.id) }))).then((loaded) => {
      if (!alive) return
      const list = loaded.map((x: { season: (typeof seasons)[number]; data: SeasonData }) => ({ data: x.data, finished: !!x.season.finished, me: pickMe(x.data, chosen) }))
      const names = [...new Set(loaded.flatMap((x) => players(x.data)))]
      setResult({ stats: careerStats(list), names, me: names.includes(chosen) ? chosen : list[0]?.me ?? '' })
    })
    return () => { alive = false }
  }, [selected, seasons, seasonId, data, chosen])

  if (!result) return <div className="empty">Calculando…</div>
  const t = result.stats
  return (
    <div className="sheet pad">
      <div className="toolbar">
        <label>Temporada <select value={selected ?? ''} onChange={(e) => setScope(e.target.value === 'all' ? 'all' : +e.target.value)}>
          {seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="all">Todas las temporadas</option>
        </select></label>
        <label>Mi piloto <select value={result.me} onChange={(e) => setMe(e.target.value)}>{result.names.map((n) => <option key={n}>{n}</option>)}</select></label>
      </div>
      <div className="facts career">
        <Fact title="Carreras disputadas" value={t.races} /><Fact title="Victorias" value={t.wins} /><Fact title="Podios" value={t.podiums} />
        <Fact title="Poles" value={t.poles} note="Salidas desde el primer puesto" /><Fact title="Vueltas rápidas" value={t.fastest} />
        <Fact title="Títulos" value={t.titles} note={t.finishedSeasons ? `En ${t.finishedSeasons} ${t.finishedSeasons === 1 ? 'temporada terminada' : 'temporadas terminadas'}` : 'Marca la temporada como terminada en «Temporadas»'} />
        <Fact title="Puntos" value={t.points} note="Carreras y sprints" /><Fact title="Posición media" value={t.avg === null ? '–' : t.avg.toFixed(1).replace('.', ',')} note="En carreras terminadas" />
        <Fact title="Retiros" value={t.retirements} note="Carreras y sprints" /><Fact title="Victorias en sprint" value={t.sprintWins} />
      </div>
    </div>
  )
}

export function Analysis() {
  const { data } = useApp()
  const [tab, setTab] = useState<Tab>('summary')
  if (!data) return <NoSeason />
  return (
    <>
      <Career />
      <Section title="Análisis por sesión">
        <SessionPicker>
          {(tel, _s, player) => (
            <>
              <Tabs<Tab> value={tab} onChange={setTab} tabs={[['summary', 'Resumen'], ['positions', 'Posiciones'], ['tyres', 'Neumáticos'], ['events', 'Sucesos'], ['cars', 'Coches']]} />
              <div className="sheet pad"><AnalysisView tel={tel} player={player} tab={tab} /></div>
            </>
          )}
        </SessionPicker>
      </Section>
    </>
  )
}
