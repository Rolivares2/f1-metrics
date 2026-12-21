// Repetición de una vuelta: el tiempo avanza y se ve dónde va cada coche sobre la pista.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { at, atTime, deltaSeries, fmtDelta, heatSegments, lossZones, mountTrackMap, type MapHandle, type TracePoint } from '../lib/trackmap.js'
import { Chart, Icon, Section, Segmented } from '../components'
import type { Series } from '../charts'

// Three.js pesa bastante: solo se descarga al abrir la vista 3D
const Replay3D = lazy(() => import('./Replay3D'))

export type ReplayLap = { name: string; color: string; points: TracePoint[] }

const SPEEDS: [string, string][] = [['0.25', '0,25×'], ['0.5', '0,5×'], ['1', '1×'], ['2', '2×'], ['4', '4×']]
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0').replace('.', ',')}`
const secs = (v: number) => Math.abs(v).toFixed(3).replace('.', ',')
const last = (points: TracePoint[]) => points[points.length - 1]

export function Replay({ laps, sector2, sector3 }: { laps: ReplayLap[]; sector2: number; sector3: number }) {
  const [a, b] = laps
  const total = Math.max(...laps.map((l) => last(l.points).time))
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState('1')
  const [view, setView] = useState<'2d' | '3d'>('2d')
  const clockRef = useRef(0)
  const mapRef = useRef<HTMLDivElement>(null)
  const map = useRef<MapHandle | null>(null)

  const heat = useMemo(() => (b ? heatSegments(a.points, b.points) : []), [a, b])
  const zones = useMemo(() => (b ? lossZones(a.points, b.points) : []), [a, b])
  const delta = useMemo((): Series[] => (b ? [{ name: `${a.name} frente a ${b.name}`, color: a.color, points: deltaSeries(a.points, b.points) }] : []), [a, b])

  const seek = (ms: number) => { clockRef.current = ms; setT(ms) }
  // al cambiar de vuelta se vuelve al principio
  useEffect(() => { setPlaying(false); seek(0) }, [laps])

  useEffect(() => {
    const el = mapRef.current
    if (!el || view !== '2d') return
    map.current = mountTrackMap(el, laps, { replay: true, heat, sector2, sector3 })
    return () => { map.current = null }
  }, [laps, heat, sector2, sector3, view])

  useEffect(() => { map.current?.setCars(laps.map((l) => atTime(l.points, t))) }, [t, laps, heat, view])

  useEffect(() => {
    if (!playing) return
    let before = performance.now()
    let frame = 0
    const tick = (now: number) => {
      clockRef.current = Math.min(total, clockRef.current + (now - before) * Number(speed))
      before = now
      setT(clockRef.current)
      if (clockRef.current >= total) setPlaying(false)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, total])

  const toggle = () => {
    if (!playing && clockRef.current >= total) seek(0)
    setPlaying(!playing)
  }

  const now = laps.map((l) => atTime(l.points, t))
  // ventaja de A: B pasó por esta misma distancia en otro instante
  const ahead = b ? (at(b.points, now[0].dist).time - t) / 1000 : 0
  const metres = b ? now[0].dist - now[1].dist : 0
  const cursor = Math.round(now[0].dist / 10) * 10

  const chart = useMemo(() => (delta.length
    ? <Chart series={delta} height={220} cursor={cursor} markers={false} yTitle="Segundos (por encima de cero vas perdiendo)" xFmt={(v) => `${Math.round(v)} m`} yFmt={(v) => v.toFixed(2).replace('.', ',')} tipFmt={fmtDelta} />
    : null), [delta, cursor])

  return (
    <>
      <Section title="Repetición" hint="Pulsa Play: el tiempo de la vuelta avanza y verás a los dos coches como dos puntos sobre su trazada. En el mapa 2D el trazado se pinta de rojo donde pierdes tiempo y de verde donde lo ganas.">
        <div className="toolbar"><Segmented<'2d' | '3d'> value={view} onChange={setView} options={[['2d', 'Mapa 2D'], ['3d', 'Vista 3D']]} /></div>
        {view === '2d'
          ? <div ref={mapRef} />
          : <Suspense fallback={<div className="empty">Cargando la vista 3D…</div>}><Replay3D laps={laps} t={t} /></Suspense>}
        <div className="replay-bar">
          <button className="btn primary" type="button" onClick={toggle} aria-label={playing ? 'Pausa' : 'Play'}>
            <Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pausa' : 'Play'}
          </button>
          <button className="icon-button" type="button" onClick={() => { setPlaying(false); seek(0) }} aria-label="Volver al inicio" title="Volver al inicio"><Icon name="restart" /></button>
          <input className="replay-time" type="range" min={0} max={Math.round(total)} step={10} value={Math.round(t)} aria-label="Instante de la vuelta"
            onChange={(e) => { setPlaying(false); seek(+e.target.value) }} />
          <output className="replay-clock">{clock(t)} <span className="dim">/ {clock(total)}</span></output>
          <Segmented options={SPEEDS} value={speed} onChange={setSpeed} />
        </div>
        <div className="replay-live">
          {laps.map((l, i) => {
            const p = now[i]
            return (
              <div key={l.name} className="live-car" style={{ '--c': l.color } as React.CSSProperties}>
                <b>{l.name}</b>
                <span className="speed">{Math.round(p.speed)}<small> km/h</small></span>
                <span>Marcha {p.gear}</span>
                <span className="pedal"><small>Acelerador</small><i style={{ width: `${p.throttle}%` }} /></span>
                <span className="pedal brake"><small>Freno</small><i style={{ width: `${p.brake}%` }} /></span>
              </div>
            )
          })}
          {b && (
            <div className={`live-gap ${ahead >= 0 ? 'up' : 'down'}`}>
              <small>Ahora mismo</small>
              <b>{secs(ahead)} s {ahead >= 0 ? 'por delante' : 'por detrás'}</b>
              <span>{Math.round(Math.abs(metres))} m {metres >= 0 ? 'por delante' : 'por detrás'} sobre la pista</span>
            </div>
          )}
        </div>
      </Section>

      {b && (
        <Section title="Dónde pierdes tiempo" hint="Los tramos de unos 150 m donde más se abre la diferencia con el rival.">
          {zones.length ? (
            <ul className="loss-list">
              {zones.map((z) => (
                <li key={z.from}>
                  <span><b>{Math.round(z.from)} – {Math.round(z.to)} m</b> pierdes {secs(z.lost)} s</span>
                  <button className="link" type="button" onClick={() => { setPlaying(false); seek(at(a.points, z.from).time) }}>Ir a este tramo</button>
                </li>
              ))}
            </ul>
          ) : <div className="empty">En esta vuelta no hay ningún tramo donde pierdas tiempo de forma clara.</div>}
        </Section>
      )}

      {chart && <Section title="Diferencia de tiempo" hint="La línea vertical marca por dónde va tu coche en la repetición.">{chart}</Section>}
    </>
  )
}
