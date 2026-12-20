import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../context'
import { load, PALETTE, save, shortName } from '../data'
import { Chart, Empty, Flag, Picker, Segmented, Team } from '../components'
import type { Standings } from '../types'

const Waiting = () => <Empty title="Todavía no hay carreras con puntos"><p>Importa los resultados de una carrera o un sprint.</p></Empty>

export function Leaders({ st }: { st: Standings }) {
  const lead = st.drivers[0]?.total ?? 0
  return (
    <div className="leaders">
      {st.drivers.slice(0, 3).map((d, i) => (
        <article key={d.name} className="leader">
          <span className="rank">{i + 1}</span><strong>{d.name}</strong>
          <div className="pts">{d.total}<small>{i ? `a ${lead - d.total} del líder` : 'puntos'}</small></div>
          <span>{d.team} · {d.wins} {d.wins === 1 ? 'victoria' : 'victorias'} · {d.podiums} {d.podiums === 1 ? 'podio' : 'podios'}</span>
        </article>
      ))}
    </div>
  )
}

export function DriverTable({ st }: { st: Standings }) {
  const { seasonId, ask, run } = useApp()
  if (!st.rounds.length) return <Waiting />
  const lead = st.drivers[0]?.total ?? 0
  const rename = async (name: string) => {
    const next = await ask({ title: 'Cambiar el nombre del piloto', message: 'Si pones el nombre de otro piloto, se unirán sus resultados.', input: name, ok: 'Guardar' })
    if (next && next !== name) await run(() => api.setAlias(seasonId!, name, next))
  }
  return (
    <>
      <Leaders st={st} />
      <div className="sheet scroll">
        <table className="tbl standings">
          <thead><tr>
            <th className="pos">Pos.</th><th className="driver">Piloto</th><th className="total">Puntos</th><th className="num">Diferencia</th><th>Equipo</th>
            {st.rounds.map((r) => <th key={r.id} className="rc"><Flag name={r.name} /><small>R{r.number} {r.name.replace('GP de ', '')}</small></th>)}
          </tr></thead>
          <tbody>
            {st.drivers.map((d) => (
              <tr key={d.name} className={d.human ? 'human' : ''}>
                <td className="pos">{d.rank}</td>
                <td className="driver">{d.name} <button className="link" onClick={() => void rename(d.name)}>editar</button></td>
                <td className="total">{d.total}</td>
                <td className="num">{d.rank === 1 ? '–' : `−${lead - d.total}`}</td>
                <Team name={d.team} />
                {d.cells.map((c, i) => {
                  if (!c) return <td key={i} className="rc dim">–</td>
                  const main = c.parts.find((p) => p.type === 'Carrera') ?? c.parts[0]
                  const out = main.status !== 'FIN'
                  return (
                    <td key={i} className={`rc ${out ? 'out' : main.pos <= 3 ? `p${main.pos}` : ''}`}>
                      <b>{c.points}</b><small>{out ? main.status : `${main.type === 'Sprint' ? 'Sprint ' : ''}${main.pos}º`}</small>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function TeamTable({ st }: { st: Standings }) {
  if (!st.rounds.length) return <Waiting />
  const max = Math.max(1, ...st.teams.map((t) => t.total))
  return (
    <div className="sheet pad">
      <section className="section"><h3>Puntos por equipo</h3>
        <div className="bars">
          {st.teams.map((t) => (
            <div key={t.name} className="bar-row"><span className="who">{t.rank}. {t.name}</span>
              <div className="track"><i style={{ width: `${(t.total / max) * 100}%`, background: t.rank === 1 ? 'var(--primary)' : 'var(--carbon-2)' }} /></div>
              <span className="val">{t.total}</span></div>
          ))}
        </div>
      </section>
      <section className="section"><h3>Carrera a carrera</h3>
        <div className="scroll"><table className="tbl">
          <thead><tr><th className="pos">Pos.</th><th>Equipo</th>{st.rounds.map((r) => <th key={r.id} className="num">R{r.number}</th>)}<th className="total">Total</th></tr></thead>
          <tbody>{st.teams.map((t) => <tr key={t.name}><td className="pos">{t.rank}</td><Team name={t.name} />{t.points.map((p, i) => <td key={i} className="num">{p || '–'}</td>)}<td className="total">{t.total}</td></tr>)}</tbody>
        </table></div>
      </section>
    </div>
  )
}

type Mode = 'points' | 'gap' | 'rank'

export function PointsChart({ st, names, mode, height = 440 }: { st: Standings; names: string[]; mode: Mode; height?: number }) {
  const n = st.rounds.length
  if (!n) return <div className="empty">Cuando haya una carrera verás aquí la evolución.</div>
  const leader = st.rounds.map((_, i) => Math.max(...st.drivers.map((d) => d.cum[i])))
  const fmt = (v: number) => (mode === 'points' ? `${Math.round(v)}` : mode === 'gap' ? (v ? `−${Math.round(v)}` : '0') : `${Math.round(v)}º`)
  const series = names.flatMap((name, index) => {
    const d = st.drivers.find((x) => x.name === name)
    if (!d) return []
    const values = mode === 'points' ? [0, ...d.cum] : mode === 'gap' ? [0, ...d.cum.map((v, i) => leader[i] - v)] : [null, ...d.rankAt]
    const points = values.flatMap((v, i) => (v === null ? [] : [[i, v] as [number, number]]))
    return [{ name, label: `${shortName(name)} ${fmt(points.at(-1)![1])}`, color: PALETTE[index % PALETTE.length], dash: index >= PALETTE.length, width: 2.6, points }]
  })
  return <Chart series={series} height={height} integerX endLabels invertY={mode !== 'points'} yMin={mode === 'rank' ? 1 : 0} yFmt={fmt} label="Evolución del campeonato"
    yTitle={mode === 'points' ? 'Puntos acumulados' : mode === 'gap' ? 'Puntos por detrás del líder' : 'Posición en el campeonato'}
    xFmt={(v) => (v ? `R${st.rounds[v - 1]?.number}` : 'Inicio')} />
}

export function Evolution({ st }: { st: Standings }) {
  const { seasonId } = useApp()
  const key = `sel:${seasonId}`
  const fallback = () => [...new Set([...st.drivers.slice(0, 5), ...st.drivers.filter((d) => d.human).slice(0, 3)].map((d) => d.name))]
  const [selected, setSelected] = useState<string[]>(() => load<string[] | null>(key, null) ?? fallback())
  const [mode, setMode] = useState<Mode>('points')
  const choose = (names: string[]) => { setSelected(names); save(key, names) }
  return (
    <div className="sheet pad">
      <div className="toolbar"><Segmented<Mode> value={mode} onChange={setMode} options={[['points', 'Puntos'], ['gap', 'Distancia al líder'], ['rank', 'Posición']]} /></div>
      <Picker
        items={st.drivers.map((d) => ({ id: d.name, name: d.name, value: d.total, color: selected.includes(d.name) ? PALETTE[selected.indexOf(d.name) % PALETTE.length] : undefined }))}
        actions={[
          ['Primeros 3', () => choose(st.drivers.slice(0, 3).map((d) => d.name))],
          ['Primeros 5', () => choose(st.drivers.slice(0, 5).map((d) => d.name))],
          ['Jugadores', () => choose(st.drivers.filter((d) => d.human).map((d) => d.name))],
          ['Ninguno', () => choose([])],
        ]}
        onToggle={(name) => choose(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name])}>
        <PointsChart st={st} names={selected} mode={mode} />
        <p className="hint">Pasa el puntero sobre una línea para destacarla y comparar.</p>
      </Picker>
    </div>
  )
}
