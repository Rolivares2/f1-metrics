import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flag } from './lib/flags.js'
import { lineChart, type LineOptions } from './lib/lines.js'
import { teamColor } from './data'
import type { DialogRequest } from './context'

const ICONS = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  trophy: 'M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z',
  flag: 'M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z',
  timer: 'M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61 1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A9 9 0 1 0 21 13c0-2.12-.74-4.07-1.97-5.61zM12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z',
  chart: 'M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z',
  live: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM7.76 16.24A6 6 0 0 1 6 12c0-1.66.67-3.16 1.76-4.24l1.42 1.42A4 4 0 0 0 8 12c0 1.1.45 2.1 1.17 2.83zm8.48 0-1.41-1.41A4 4 0 0 0 16 12c0-1.1-.45-2.1-1.17-2.83l1.41-1.41A6 6 0 0 1 18 12c0 1.66-.67 3.16-1.76 4.24z',
  upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z',
  menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
}
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

/** El SVG sale de nuestra propia tabla de banderas, nunca de datos del usuario. */
export function Flag({ name }: { name?: string }) {
  const svg = flag(name)
  return svg ? <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: svg }} /> : null
}

export const Team = ({ name }: { name: string }) => (
  <td className="team"><span className="swatch" style={{ background: teamColor(name) }} />{name}</td>
)

export function Table({ head, children, className = '' }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className="scroll">
      <table className={`tbl ${className}`}>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  )
}

export const Fact = ({ title, value, note }: { title: string; value: ReactNode; note?: ReactNode }) => (
  <div className="fact"><h4>{title}</h4><b>{value}</b><span>{note}</span></div>
)

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty sheet"><h3>{title}</h3>{children}</div>
)

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <nav className="tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} className={`tab ${value === id ? 'on' : ''}`} onClick={() => onChange(id)}>{label}</button>
      ))}
    </nav>
  )
}

export function Segmented<T extends string>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="group">
      {options.map(([id, label]) => <button key={id} className={value === id ? 'on' : ''} onClick={() => onChange(id)}>{label}</button>)}
    </div>
  )
}

/** Lista de pilotos que hace de leyenda y de selector. */
export function Picker({ items, actions, onToggle, children }: {
  items: { id: string; name: string; value: ReactNode; color?: string }[]
  actions: [string, () => void][]
  onToggle: (id: string) => void
  children: ReactNode
}) {
  return (
    <div className="split">
      <aside className="picker" aria-label="Pilotos que se muestran">
        <div className="picker-actions">{actions.map(([text, run]) => <button key={text} className="link" onClick={run}>{text}</button>)}</div>
        {items.map((it) => (
          <button key={it.id} className={`pick ${it.color ? 'on' : ''}`} aria-pressed={!!it.color}
            style={it.color ? ({ '--c': it.color } as React.CSSProperties) : undefined} onClick={() => onToggle(it.id)}>
            <i /><span>{it.name}</span><em>{it.value}</em>
          </button>
        ))}
      </aside>
      <div>{children}</div>
    </div>
  )
}

/** Envuelve el motor de gráficos SVG. */
export function Chart(options: LineOptions) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (ref.current) lineChart(ref.current, options) })
  return <div ref={ref} />
}

export function Dialog({ request, onClose }: { request: DialogRequest; onClose: (value: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const known = request.options?.some((o) => o.value === request.input)
  const [selected, setSelected] = useState(request.options ? (known ? request.input! : request.input ? '__custom' : '') : '')
  const [text, setText] = useState(known ? '' : request.input ?? '')
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])

  const custom = !request.options || selected === '__custom'
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (request.input === undefined) return onClose('')
    onClose(custom ? text.trim() || null : selected)
  }
  return (
    <dialog ref={ref} onClose={() => onClose(null)}>
      <form className="dlg-body" onSubmit={submit}>
        <h2>{request.title}</h2>
        {request.message && <p>{request.message}</p>}
        {request.options && (
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">Sin nombre</option>
            {request.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            <option value="__custom">Otro nombre…</option>
          </select>
        )}
        {request.input !== undefined && custom && <input type="text" maxLength={80} value={text} autoFocus required onChange={(e) => setText(e.target.value)} />}
        <div className="dlg-actions">
          <button className={`btn ${request.danger ? 'danger-solid' : 'primary'}`} type="submit">{request.ok ?? 'Aceptar'}</button>
          <button className="btn" type="button" onClick={() => onClose(null)}>Cancelar</button>
        </div>
      </form>
    </dialog>
  )
}
