// Piezas compartidas por las pantallas que leen telemetría.
import { useEffect, useState } from 'react'
import { api } from '../api'
import { fmtMs, num, PARTS } from '../data'
import type { Lap, Telemetry } from '../types'

export function useTelemetry(id: number | null) {
  const [state, setState] = useState<{ id: number; tel?: Telemetry; error?: string } | null>(null)
  useEffect(() => {
    if (id === null) return
    let alive = true
    api.telemetry(id).then((tel) => alive && setState({ id, tel }), (e: Error) => alive && setState({ id, error: e.message }))
    return () => { alive = false }
  }, [id])
  return state && state.id === id ? state : null
}

const COMPOUNDS: Record<number, [string, string]> = { 16: ['Blando', '#D9534F'], 17: ['Medio', '#E8B923'], 18: ['Duro', '#F4F1E6'], 7: ['Intermedio', '#5AA469'], 8: ['Lluvia', '#4A7FB5'] }
export const compoundInfo = (c: number): [string, string] => COMPOUNDS[c] ?? ['–', '#ccc']
export function Compound({ id }: { id: number }) {
  if (!id) return <>–</>
  const [name, color] = compoundInfo(id)
  return <span className="compound"><i style={{ '--t': color } as React.CSSProperties} />{name}</span>
}

export const SECTORS = ['s1', 's2', 's3'] as const
type Timed = 'time' | 's1' | 's2' | 's3'
export const validMin = (laps: Lap[], key: Timed) => Math.min(...laps.filter((l) => l[key] > 0 && l.valid).map((l) => l[key]))

/** Celda de sector: solo el número lleva color (mejor de la sesión, personal o sin mejorar). */
export function SectorCell({ lap, k, session, own }: { lap: Lap; k: Timed; session: number; own: number }) {
  if (!lap[k]) return <td className="num">–</td>
  if (!lap.valid) return <td className="sec invalid" title="Vuelta no válida">{fmtMs(lap[k])}</td>
  return <td className={`sec ${lap[k] <= session ? 'best' : lap[k] <= own ? 'own' : 'other'}`}>{fmtMs(lap[k])}</td>
}

export const SectorKey = () => (
  <div className="key">
    <span><i className="swatch-sec best" />Mejor de la sesión</span><span><i className="swatch-sec own" />Mejor personal</span>
    <span><i className="swatch-sec other" />Sin mejorar</span><span className="out-text">Tachado: vuelta no válida</span>
  </div>
)

const level = (v: number) => (v < 25 ? 'lv0' : v < 50 ? 'lv1' : v < 75 ? 'lv2' : 'lv3')
export function Gauges({ parts }: { parts: [string, number][] }) {
  return (
    <div className="parts">
      {parts.map(([label, v]) => (
        <div key={label} className={`part ${level(v)}`}><span>{label}</span><b>{num(Math.round(v))} %</b><i style={{ width: `${Math.min(100, v)}%` }} /></div>
      ))}
    </div>
  )
}
export const engineParts = (damage: Record<string, unknown>): [string, number][] => PARTS.map(([k, label]) => [label, damage[k] as number])
