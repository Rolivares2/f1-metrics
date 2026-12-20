// Gráficos de líneas sobre Recharts.
import { useMemo, useState } from 'react'
import {
  Brush, CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

/** [x, y, marcado]: las marcas (paradas en boxes) se dibujan como cuadrados. */
export type Point = [number, number] | [number, number, unknown]
export interface Series {
  name: string; color: string; points: Point[]
  label?: string; dash?: boolean; width?: number; opacity?: number
}
export interface ChartProps {
  series: Series[]; height?: number; label?: string; yTitle?: string
  xFmt?: (v: number) => string; yFmt?: (v: number) => string; tipFmt?: (v: number) => string
  invertY?: boolean; yMin?: number; yMax?: number; markers?: boolean; integerX?: boolean
  /** leyenda con el nombre corto y el valor final de cada serie */
  endLabels?: boolean
  bands?: { from: number; to: number; label: string }[]
  /** gráficos con el mismo syncId comparten puntero y zoom */
  syncId?: string
  zoom?: boolean
  cursor?: number | null
  onHover?: (x: number) => void
}

type Row = { x: number; [key: string]: number | boolean | undefined }

function Dot({ cx, cy, color, marked, markers }: { cx?: number; cy?: number; color: string; marked: boolean; markers: boolean }) {
  if (cx === undefined || cy === undefined) return null
  if (marked) return <rect x={cx - 4} y={cy - 4} width={8} height={8} fill="#fff" stroke={color} strokeWidth={2} />
  return markers ? <circle cx={cx} cy={cy} r={2.6} fill={color} /> : null
}

export function Chart({
  series, height = 340, label, yTitle, xFmt = String, yFmt = String, tipFmt = yFmt, invertY, yMin, yMax,
  markers = true, integerX, endLabels, bands = [], syncId, zoom, cursor, onHover,
}: ChartProps) {
  const [focus, setFocus] = useState<number | null>(null)
  const data = useMemo(() => {
    const rows = new Map<number, Row>()
    series.forEach((s, i) => {
      for (const [x, y, mark] of s.points) {
        const row = rows.get(x) ?? { x }
        row[`s${i}`] = y
        if (mark) row[`m${i}`] = true
        rows.set(x, row)
      }
    })
    return [...rows.values()].sort((a, b) => a.x - b.x)
  }, [series])

  if (!data.length) return <div className="empty">No hay datos para mostrar. Marca algún piloto en la lista.</div>
  return (
    <figure className="chart" aria-label={label ?? yTitle ?? 'Gráfico'}>
      {yTitle && <figcaption>{yTitle}</figcaption>}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} syncId={syncId} syncMethod="value" margin={{ top: 8, right: 16, bottom: 4, left: 0 }}
          onMouseMove={(state) => { if (state.activeLabel !== undefined) onHover?.(Number(state.activeLabel)) }}
          onMouseLeave={() => setFocus(null)}>
          <CartesianGrid vertical={false} stroke="#E6E7EC" />
          {bands.map((b, i) => (
            <ReferenceArea key={i} x1={b.from - 0.5} x2={b.to + 0.5} fill="#FFD12E" fillOpacity={0.2} ifOverflow="hidden"
              label={{ value: b.label, position: 'insideTopLeft', fontSize: 11, fill: '#B26A00' }} />
          ))}
          <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} allowDecimals={!integerX} tickFormatter={xFmt} tick={{ fontSize: 12 }} />
          <YAxis width={72} reversed={invertY} domain={[yMin ?? 'auto', yMax ?? 'auto']} tickFormatter={yFmt} tick={{ fontSize: 12 }} />
          {cursor !== undefined && cursor !== null && <ReferenceLine x={cursor} stroke="#D50A0A" strokeDasharray="3 3" />}
          <Tooltip isAnimationActive={false} content={({ active, label: at, payload }) => {
            if (!active || !payload?.length) return null
            const rows = [...payload].filter((p) => typeof p.value === 'number')
              .sort((a, b) => (invertY ? Number(a.value) - Number(b.value) : Number(b.value) - Number(a.value)))
            return (
              <div className="tip">
                <h4>{xFmt(Number(at))}</h4>
                <ul>
                  {rows.slice(0, 10).map((p) => {
                    const i = Number(String(p.dataKey).slice(1))
                    return <li key={i} className={focus === i ? 'focus' : ''}><span className="dot" style={{ '--c': series[i]?.color } as React.CSSProperties} /><span className="tn">{series[i]?.name}</span><b>{tipFmt(Number(p.value))}</b></li>
                  })}
                  {rows.length > 10 && <li>y {rows.length - 10} más</li>}
                </ul>
              </div>
            )
          }} />
          {endLabels && (
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }}
              onMouseEnter={(entry) => setFocus(Number(String(entry.dataKey).slice(1)))} onMouseLeave={() => setFocus(null)} />
          )}
          {series.map((s, i) => (
            <Line key={`${s.name}-${i}`} dataKey={`s${i}`} name={s.label ?? s.name} stroke={s.color} strokeWidth={s.width ?? 2.2}
              strokeOpacity={focus === null || focus === i ? s.opacity ?? 1 : 0.2} strokeDasharray={s.dash ? '6 4' : undefined}
              connectNulls isAnimationActive={false} onMouseEnter={() => setFocus(i)}
              dot={(p: { cx?: number; cy?: number; payload?: Row; index?: number }) => (
                <Dot key={p.index} cx={p.cx} cy={p.cy} color={s.color} markers={markers} marked={!!p.payload?.[`m${i}`] && p.payload?.[`s${i}`] !== undefined} />
              )} />
          ))}
          {zoom && <Brush dataKey="x" height={22} stroke="#38383F" tickFormatter={xFmt} />}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}
