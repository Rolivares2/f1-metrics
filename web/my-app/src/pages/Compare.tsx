// Comparación de dos vueltas: mapa con la trazada, delta y canales sincronizados.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { fmtMs } from '../data'
import { at, deltaSeries, fmtDelta, mountTrackMap, toPoints, type TracePoint } from '../lib/trackmap.js'
import { Chart, Section, Segmented } from '../components'
import { Replay } from './Replay'
import type { Series } from '../charts'
import type { Telemetry, TelDriver } from '../types'

const COLORS = ['#0A84FF', '#FF9500']
const CHANNELS: { field: string; title: string; unit: string; height: number; min?: number; max?: number }[] = [
  { field: 'speed', title: 'Velocidad', unit: 'km/h', height: 300 },
  { field: 'throttle', title: 'Acelerador', unit: '%', height: 180, min: 0, max: 100 },
  { field: 'brake', title: 'Freno', unit: '%', height: 180, min: 0, max: 100 },
  { field: 'gear', title: 'Marcha', unit: '', height: 180, min: 0, max: 8 },
  { field: 'steer', title: 'Volante', unit: '%', height: 180, min: -100, max: 100 },
]
type Choice = { car: number | null; lap: number | null }
type LoadedLap = { name: string; color: string; points: TracePoint[] }
const metres = (v: number) => `${Math.round(v)} m`

export function Compare({ sessionId, tel, player }: { sessionId: number; tel: Telemetry; player?: TelDriver }) {
  const bestLap = (car: number) => tel.laps.filter((l) => l.car === car && l.time && tel.traces.some((t) => t.car === car && t.lap === l.lap))
    .sort((a, b) => a.time - b.time)[0]?.lap ?? tel.traces.find((t) => t.car === car)?.lap ?? null
  const rival = [...tel.drivers].filter((d) => d.bestMs && d.car !== player?.car).sort((a, b) => a.bestMs - b.bestMs)[0]
  const [a, setA] = useState<Choice>(() => ({ car: player?.car ?? null, lap: player ? bestLap(player.car) : null }))
  const [b, setB] = useState<Choice>(() => ({ car: rival?.car ?? null, lap: rival ? bestLap(rival.car) : null }))
  const mapRef = useRef<HTMLDivElement>(null)
  const mapHandle = useRef<{ set(d: number): void } | null>(null)
  const [laps, setLaps] = useState<LoadedLap[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [mode, setMode] = useState<'replay' | 'charts'>('replay')
  const name = (car: number | null) => tel.drivers.find((d) => d.car === car)?.driver ?? ''

  useEffect(() => {
    let alive = true
    const load = (c: Choice, color: string) => (c.car === null || c.lap === null ? Promise.resolve(null)
      : api.trace(sessionId, c.car, c.lap).then((t) => ({ name: `${name(c.car)}, vuelta ${c.lap}`, color, points: toPoints(t) })))
    Promise.all([load(a, COLORS[0]), load(b, COLORS[1])]).then((found) => {
      if (alive) setLaps(found.flatMap((l) => (l && l.points.length > 1 ? [l] : [])))
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, a.car, a.lap, b.car, b.lap])

  useEffect(() => {
    const el = mapRef.current
    mapHandle.current = null
    if (!el || mode !== 'charts') return
    if (laps.length) mapHandle.current = mountTrackMap(el, laps, { onMove: setCursor, sector2: tel.info.sector2LapDistanceStart, sector3: tel.info.sector3LapDistanceStart })
    else el.innerHTML = '<div class="empty">No hay datos de esta vuelta.</div>'
  }, [laps, tel, mode])

  // las dos vueltas se muestrean en las mismas distancias para que el puntero las compare
  const channels = useMemo(() => {
    const step = 10
    const end = Math.max(0, ...laps.map((l) => l.points[l.points.length - 1].dist))
    return Object.fromEntries(CHANNELS.map((c) => [c.field, laps.map((l): Series => {
      const points: [number, number][] = []
      for (let d = step; d <= Math.min(end, l.points[l.points.length - 1].dist); d += step) points.push([d, Math.round(at(l.points, d)[c.field])])
      return { name: l.name, color: l.color, points }
    })]))
  }, [laps])
  const delta = useMemo((): Series[] => (laps.length === 2
    ? [{ name: `${laps[0].name} frente a ${laps[1].name}`, color: COLORS[0], points: deltaSeries(laps[0].points, laps[1].points) }] : []), [laps])

  const hover = (d: number) => mapHandle.current?.set(d)

  if (!tel.traces.length) return <div className="empty">Esta sesión no guardó el detalle de cada vuelta.</div>
  const picker = (label: string, color: string, choice: Choice, set: (c: Choice) => void, optional: boolean) => (
    <div className="toolbar">
      <span className="swatch" style={{ background: color }} />
      <label>{label} <select value={choice.car ?? ''} onChange={(e) => { const car = e.target.value === '' ? null : +e.target.value; set({ car, lap: car === null ? null : bestLap(car) }) }}>
        {optional && <option value="">Nadie</option>}
        {tel.drivers.map((d) => <option key={d.car} value={d.car}>{d.driver}</option>)}
      </select></label>
      <label>Vuelta <select value={choice.lap ?? ''} onChange={(e) => set({ ...choice, lap: +e.target.value })}>
        {tel.traces.filter((t) => t.car === choice.car).map((t) => <option key={t.lap} value={t.lap}>{t.lap} ({fmtMs(tel.laps.find((l) => l.car === t.car && l.lap === t.lap)?.time)})</option>)}
      </select></label>
    </div>
  )
  return (
    <>
      {picker('Piloto', COLORS[0], a, setA, false)}
      {picker('Comparar con', COLORS[1], b, setB, true)}
      <div className="toolbar"><Segmented<'replay' | 'charts'> value={mode} onChange={setMode} options={[['replay', 'Repetición'], ['charts', 'Gráficos']]} /></div>
      {mode === 'replay' ? (laps.length
        ? <Replay laps={laps} sector2={tel.info.sector2LapDistanceStart} sector3={tel.info.sector3LapDistanceStart} />
        : <div className="empty">No hay datos de esta vuelta.</div>) : <>
      <p className="hint">Pasa el puntero por cualquier gráfico: el mapa y el resto se mueven al mismo punto.</p>
      <Section title="Trazada"><div ref={mapRef} /></Section>
      <Section title="Diferencia de tiempo" hint="Por encima de cero, el primer piloto va perdiendo; por debajo, va ganando.">
        {delta.length
          ? <Chart series={delta} height={240} syncId="compare" cursor={cursor} onHover={hover} markers={false} yTitle="Segundos" xFmt={metres} yFmt={(v) => v.toFixed(2).replace('.', ',')} tipFmt={fmtDelta} />
          : <div className="empty">Elige una vuelta en «Comparar con» para ver la diferencia.</div>}
      </Section>
      {CHANNELS.map((c) => (
        <Section key={c.field} title={c.title} hint={c.field === 'speed' ? 'Arrastra los extremos de la barra inferior para acercar un tramo en todos los gráficos.' : undefined}>
          <Chart series={channels[c.field] ?? []} height={c.height} syncId="compare" cursor={cursor} onHover={hover} markers={false} zoom={c.field === 'speed'}
            yTitle={c.unit} yMin={c.min} yMax={c.max} xFmt={metres} />
        </Section>
      ))}
      </>}
    </>
  )
}
