import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flag } from './lib/flags.js'
import { teamColor } from './data'
import type { DialogRequest } from './context'

const ICONS = {
  dashboard: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3" /><path d="M12 13v4M8.5 20h7M10 17h4" /></>,
  flag: <><path d="M5.5 21V4" /><path d="M5.5 4.5c3-1.6 5 1.6 8 0s4-1 5 0v8c-1-1-2-1.5-5 0s-5-1.6-8 0" /></>,
  timer: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V9M9.5 2.5h5M12 2.5V6" /></>,
  chart: <><path d="M4 19.5V4.5" /><path d="M4 19.5h16" /><path d="m7.5 14.5 3.5-4 3 2.5 4.5-6" /></>,
  live: <><circle cx="12" cy="12" r="2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></>,
  upload: <><path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5" /><path d="M5 14v4.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V14" /></>,
  trash: <><path d="M4.5 7h15M10 7V5.5A1.5 1.5 0 0 1 11.5 4h1A1.5 1.5 0 0 1 14 5.5V7" /><path d="m6.5 7 .8 11.2A1.9 1.9 0 0 0 9.2 20h5.6a1.9 1.9 0 0 0 1.9-1.8L17.5 7M10 11v5M14 11v5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  play: <path d="M8 5.5v13l11-6.5z" fill="currentColor" />,
  pause: <><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" /></>,
  restart: <><path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" /><path d="M4.5 4.5v4h4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  monitor: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" /></>,
  moon: <path d="M20 14.2A8 8 0 0 1 9.8 4 8 8 0 1 0 20 14.2z" />,
}
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>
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

export { Chart } from './charts'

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
