// Comparación de dos vueltas: mapa con la trazada, delta y canales sincronizados.
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { fmtMs } from '../data'
import { lineChart, type LineOptions } from '../lib/lines.js'
import { deltaSeries, fmtDelta, mountTrackMap, toPoints } from '../lib/trackmap.js'
import { Section } from '../components'
import type { Telemetry, TelDriver } from '../types'

const COLORS = ['#0067FF', '#FF7A00']
const CHANNELS: { field: string; title: string; unit: string; height: number; min?: number; max?: number }[] = [
  { field: 'speed', title: 'Velocidad', unit: 'km/h', height: 300 },
  { field: 'throttle', title: 'Acelerador', unit: '%', height: 180, min: 0, max: 100 },
  { field: 'brake', title: 'Freno', unit: '%', height: 180, min: 0, max: 100 },
  { field: 'gear', title: 'Marcha', unit: '', height: 180, min: 0, max: 8 },
  { field: 'steer', title: 'Volante', unit: '%', height: 180, min: -100, max: 100 },
]
type Choice = { car: number | null; lap: number | null }

export function Compare({ sessionId, tel, player }: { sessionId: number; tel: Telemetry; player?: TelDriver }) {
  const bestLap = (car: number) => tel.laps.filter((l) => l.car === car && l.time && tel.traces.some((t) => t.car === car && t.lap === l.lap))
    .sort((a, b) => a.time - b.time)[0]?.lap ?? tel.traces.find((t) => t.car === car)?.lap ?? null
  const rival = [...tel.drivers].filter((d) => d.bestMs && d.car !== player?.car).sort((a, b) => a.bestMs - b.bestMs)[0]
  const [a, setA] = useState<Choice>(() => ({ car: player?.car ?? null, lap: player ? bestLap(player.car) : null }))
  const [b, setB] = useState<Choice>(() => ({ car: rival?.car ?? null, lap: rival ? bestLap(rival.car) : null }))
  const root = useRef<HTMLDivElement>(null)
  const name = (car: number | null) => tel.drivers.find((d) => d.car === car)?.driver ?? ''

  useEffect(() => {
    let alive = true
    const el = (key: string) => root.current!.querySelector<HTMLElement>(`[data-chart="${key}"]`)!
    const load = (c: Choice) => (c.car === null || c.lap === null ? Promise.resolve(null) : api.trace(sessionId, c.car, c.lap))
    Promise.all([load(a), load(b)]).then((traces) => {
      if (!alive || !root.current) return
      const chosen = [a, b]
      const laps = traces.flatMap((t, i) => (t ? [{ name: `${name(chosen[i].car)}, vuelta ${chosen[i].lap}`, color: COLORS[i], points: toPoints(t), trace: t }] : []))
      const charts: { setCursor(x: number | null): void }[] = []
      let map: ReturnType<typeof mountTrackMap> = null
      const sync = (d: number, from: unknown) => {
        for (const c of charts) if (c !== from) c.setCursor(d)
        if (from !== 'map') map?.set(d)
      }
      const add = (key: string, options: LineOptions) => {
        const handle: { setCursor(x: number | null): void } = lineChart(el(key), { markers: false, xFmt: (v) => `${v} m`, onHover: (d) => sync(d, handle), ...options })
        charts.push(handle)
      }
      const mapEl = root.current.querySelector<HTMLElement>('[data-map]')!
      if (laps.length) map = mountTrackMap(mapEl, laps, { onMove: (d) => sync(d, 'map'), sector2: tel.info.sector2LapDistanceStart, sector3: tel.info.sector3LapDistanceStart })
      else mapEl.innerHTML = '<div class="empty">No hay datos de esta vuelta.</div>'
      if (laps.length === 2) {
        const delta = deltaSeries(laps[0].points, laps[1].points)
        add('delta', {
          label: 'Diferencia de tiempo', height: 240, yTitle: 'Segundos', yFmt: (v) => v.toFixed(2).replace('.', ','), tipFmt: fmtDelta,
          series: [
            { name: 'Referencia', color: COLORS[1], dash: true, silent: true, points: [[delta[0]?.[0] ?? 0, 0], [delta.at(-1)?.[0] ?? 1, 0]] },
            { name: laps[0].name, color: COLORS[0], points: delta },
          ],
        })
      } else el('delta').innerHTML = '<div class="empty">Elige una vuelta en «Comparar con» para ver la diferencia.</div>'
      for (const c of CHANNELS) {
        add(c.field, {
          label: c.title, height: c.height, yTitle: c.unit, yFmt: (v) => `${Math.round(v)}`, yMin: c.min, yMax: c.max,
          series: laps.map((l) => ({ name: l.name, color: l.color, points: l.trace.samples.map((x) => [x[0], x[l.trace.fields.indexOf(c.field)]] as [number, number]).sort((p, q) => p[0] - q[0]) })),
        })
      }
    })
    return () => { alive = false }
  })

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
      <p className="hint">Pasa el puntero por cualquier gráfico: el mapa y el resto se mueven al mismo punto.</p>
      <div ref={root}>
        <Section title="Trazada"><div data-map /></Section>
        <Section title="Diferencia de tiempo" hint="Por encima de cero, el primer piloto va perdiendo; por debajo, va ganando."><div data-chart="delta" /></Section>
        {CHANNELS.map((c) => <Section key={c.field} title={c.title}><div data-chart={c.field} /></Section>)}
      </div>
    </>
  )
}
