import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { load, save } from './data'
import { AppContext, LiveContext, type AppState, type DialogRequest } from './context'
import { Dialog, Icon, type IconName } from './components'
import { Dashboard } from './pages/Dashboard'
import { Seasons } from './pages/Seasons'
import { Sessions } from './pages/Sessions'
import { SessionDetail } from './pages/SessionDetail'
import { Analysis, Laps } from './pages/Analysis'
import { Connection } from './pages/Connection'
import type { LiveState, Season, SeasonData } from './types'

const SECTIONS: { id: string; label: string; icon: IconName; intro: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', intro: 'Cómo va el campeonato, de un vistazo.' },
  { id: 'temporadas', label: 'Temporadas', icon: 'trophy', intro: 'Tus campeonatos y sus clasificaciones.' },
  { id: 'sesiones', label: 'Sesiones', icon: 'flag', intro: 'Resultados de cada Gran Premio.' },
  { id: 'vueltas', label: 'Vueltas', icon: 'timer', intro: 'Tiempos, sectores y comparación de vueltas.' },
  { id: 'analisis', label: 'Análisis de datos', icon: 'chart', intro: 'Tus números de la temporada y el análisis de cada sesión.' },
  { id: 'conexion', label: 'Conexión con el juego', icon: 'live', intro: 'Estado de la telemetría, ajustes y carrera en directo.' },
]

// "#sesiones/12" abre la ficha de la sesión 12
const readRoute = () => {
  const [id, open] = location.hash.slice(1).split('/')
  return { section: SECTIONS.some((s) => s.id === id) ? id : 'dashboard', open: +open || null }
}

async function importFiles(seasonId: number, files: File[]) {
  const stamp = (f: File) => {
    const m = /(\d{2})(\d{2})(\d{4})_(\d{2})(\d{2})/.exec(f.name)
    return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : f.lastModified
  }
  const lines: { kind: string; text: string }[] = []
  // en orden cronológico, para que las sesiones se agrupen bien
  for (const f of [...files].sort((a, b) => stamp(a) - stamp(b))) {
    try {
      const r = await api.importCsv(seasonId, { filename: f.name, lastModified: f.lastModified, content: await f.text() })
      if (r.status === 'imported') lines.push({ kind: 'ok', text: `${f.name}: ${r.type?.toLowerCase()} añadida a la carrera ${r.roundNumber}` })
      else lines.push({ kind: r.status === 'duplicate' ? 'warn' : 'err', text: `${f.name}: ${r.message}` })
    } catch (e) {
      lines.push({ kind: 'err', text: `${f.name}: ${(e as Error).message}` })
    }
  }
  return lines
}

type ThemePref = 'light' | 'dark' | 'system'
const THEMES: [ThemePref, string, IconName][] = [['light', 'Claro', 'sun'], ['dark', 'Oscuro', 'moon'], ['system', 'Sistema', 'monitor']]

export default function App() {
  const [route, setRoute] = useState(readRoute)
  const [seasons, setSeasons] = useState<Season[]>([])
  const [seasonId, setSeason] = useState<number | null>(() => load('seasonId', null))
  const [data, setData] = useState<SeasonData | null>(null)
  const [me, setMeState] = useState<string>(() => load('me', ''))
  const [live, setLive] = useState<LiveState | null>(null)
  const [toasts, setToasts] = useState<{ id: number; text: string; error: boolean }[]>([])
  const [pending, setPending] = useState<(DialogRequest & { resolve: (v: string | null) => void }) | null>(null)
  const [importLog, setImportLog] = useState<{ kind: string; text: string }[]>([])
  const [menu, setMenu] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [loaded, setLoaded] = useState(false)
  // null = seguir al sistema hasta que la persona elija
  const [theme, setTheme] = useState<ThemePref>(() => { const t = load<string | null>('theme', null); return t === 'light' || t === 'dark' ? t : 'system' })

  const toast = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random()
    setToasts((all) => [...all, { id, text, error }])
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), 4200)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const list = await api.seasons()
      const stored = load<number | null>('seasonId', null)
      const id = list.some((s) => s.id === stored) ? stored : list[0]?.id ?? null
      const next = id === null ? null : await api.season(id)
      setSeasons(list)
      setSeason(id)
      setData(next)
      save('seasonId', id)
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      setLoaded(true)
    }
  }, [toast])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); setMenu(false); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    const events = new EventSource('/api/live/stream')
    events.addEventListener('live', (e) => setLive(JSON.parse(e.data)))
    events.addEventListener('saved', (e) => {
      const saved = JSON.parse(e.data)
      toast(`Sesión guardada: ${saved.gp} · ${saved.type}`)
      void refresh()
    })
    return () => events.close()
  }, [refresh, toast])

  const state: AppState = {
    seasons, seasonId, data, me, toast, refresh,
    setMe: (name) => { setMeState(name); save('me', name) },
    setSeasonId: (id) => { save('seasonId', id); setImportLog([]); void refresh() },
    run: async (action) => {
      try { await action() } catch (e) { toast((e as Error).message, true) }
      await refresh()
    },
    ask: (request) => new Promise((resolve) => setPending({ ...request, resolve })),
  }

  const addFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])].filter((f) => /\.csv$/i.test(f.name))
    if (seasonId === null) return toast('Crea primero una temporada', true)
    if (!files.length) return toast('Solo se admiten archivos .csv', true)
    setImportLog(await importFiles(seasonId, files))
    await refresh()
  }

  const section = SECTIONS.find((s) => s.id === route.section)!
  useEffect(() => {
    document.title = `${section.label} · F1 Metrics`
    document.body.dataset.section = section.id
  }, [section])

  const canImport = seasonId !== null && (section.id === 'dashboard' || (section.id === 'sesiones' && !route.open))
  const pages: Record<string, React.ReactNode> = {
    dashboard: <Dashboard />,
    temporadas: <Seasons />,
    sesiones: route.open ? <SessionDetail key={route.open} id={route.open} /> : <Sessions />,
    vueltas: <Laps />,
    analisis: <Analysis />,
    conexion: <Connection />,
  }

  return (
    <AppContext.Provider value={state}>
      <LiveContext.Provider value={live}>
        <div className={menu ? 'side-open' : ''}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false) }}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files) }}>
          <header className="top">
            <div className="brand">
              <button className="icon-button burger" onClick={() => setMenu(!menu)} aria-label="Abrir el menú"><Icon name="menu" /></button>
              <a className="brand-link" href="#dashboard" aria-label="F1 Metrics, ir al Dashboard">
                <img className="brand-mark" src="/logo.svg" alt="" width="34" height="34" />
                <span><b>F1</b> Metrics</span>
              </a>
              {live?.receiving && <span className="live-badge">En directo</span>}
            </div>
            <div className="season-bar">
              <label htmlFor="season-select">Temporada</label>
              <select id="season-select" value={seasonId ?? ''} disabled={seasonId === null} onChange={(e) => state.setSeasonId(+e.target.value)}>
                {seasons.length ? seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : <option value="">Aún no hay ninguna</option>}
              </select>
              {(() => {
                // un solo botón que recorre claro → oscuro → sistema
                const at = THEMES.findIndex(([id]) => id === theme)
                const [, label, icon] = THEMES[at]
                const [nextId, nextLabel] = THEMES[(at + 1) % THEMES.length]
                return (
                  <button className="icon-button" aria-label={`Tema: ${label}. Pulsa para cambiar a ${nextLabel}`} title={`Tema: ${label} (pulsa para ${nextLabel})`}
                    onClick={() => { setTheme(nextId); save('theme', nextId) }}>
                    <Icon name={icon} />
                  </button>
                )
              })()}
            </div>
          </header>
          <div className="layout">
            <nav className="side" aria-label="Secciones">
              {SECTIONS.map((s) => (
                <a key={s.id} className={`side-item ${s.id === section.id ? 'on' : ''}`} href={`#${s.id}`} aria-current={s.id === section.id ? 'page' : undefined}>
                  <Icon name={s.icon} /><span>{s.label}</span>
                </a>
              ))}
            </nav>
            <div className="scrim" onClick={() => setMenu(false)} />
            <main id="app">
              <div className="page-head"><h1>{section.label}</h1><p>{section.intro}</p></div>
              {canImport && (
                <>
                  <section id="drop" className="drop" aria-label="Importar resultados">
                    <div className="drop-text"><strong>Añadir resultados</strong><span>Arrastra aquí los archivos CSV del juego; cada uno se coloca en su carrera.</span></div>
                    <label className="btn primary"><Icon name="upload" />Elegir archivos
                      <input type="file" accept=".csv,text/csv" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = '' }} />
                    </label>
                  </section>
                  <div id="import-log" className="import-log" aria-live="polite">{importLog.map((l, i) => <div key={i} className={l.kind}>{l.text}</div>)}</div>
                </>
              )}
              {loaded && <div key={`${section.id}-${seasonId}`}>{pages[section.id]}</div>}
            </main>
          </div>
          {dragging && <div className="drag-overlay">Suelta los archivos para añadirlos</div>}
          <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.error ? 'error' : ''}`}>{t.text}</div>)}</div>
          {pending && <Dialog request={pending} onClose={(value) => { setPending(null); pending.resolve(value) }} />}
        </div>
      </LiveContext.Provider>
    </AppContext.Provider>
  )
}
