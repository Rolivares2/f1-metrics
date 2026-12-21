// Cálculos y formatos compartidos por las pantallas.
import type { Result, Round, SeasonData, Session } from './types'

export const SESSION_TYPES = ['Carrera', 'Sprint', 'Clasificación', 'Práctica', 'Contrarreloj', 'Otra']
export const PALETTE = ['#FF3B30', '#0A84FF', '#30B050', '#FF9500', '#AF52DE', '#8E8E93', '#00B5CC', '#FF2D87', '#B8A200', '#5E5CE6', '#A2845E', '#5AA0B8']
export const WEATHER = ['Despejado', 'Algo nublado', 'Nublado', 'Lluvia ligera', 'Lluvia fuerte', 'Tormenta']
export const PARTS: [string, string][] = [['engineICEWear', 'Motor térmico'], ['engineTCWear', 'Turbo'], ['engineMGUHWear', 'MGU-H'], ['engineMGUKWear', 'MGU-K'], ['engineESWear', 'Batería'], ['engineCEWear', 'Electrónica'], ['gearBoxDamage', 'Caja de cambios']]
export const BODY: [string, string][] = [['frontLeftWingDamage', 'Alerón delantero izq.'], ['frontRightWingDamage', 'Alerón delantero der.'], ['rearWingDamage', 'Alerón trasero'], ['floorDamage', 'Suelo'], ['diffuserDamage', 'Difusor'], ['sidepodDamage', 'Pontones'], ['engineDamage', 'Motor']]
const MODES: Record<number, string> = {
  4: 'Grand Prix', 5: 'Contrarreloj', 6: 'Pantalla dividida', 7: 'Multijugador online', 15: 'Evento semanal online', 17: 'Modo historia',
  27: 'Carrera Mi Equipo', 28: 'Carrera de piloto', 29: 'Carrera online', 30: 'Carrera desafío', 75: 'Modo historia APXGP',
}

export const fmtMs = (v?: number | null) => {
  if (!v) return '–'
  const t = Math.round(v)
  const m = Math.floor(t / 60000)
  const s = ((t % 60000) / 1000).toFixed(3).replace('.', ',')
  return m ? `${m}:${s.padStart(6, '0')}` : s
}
export const num = (v: number, d = 1) => (Number.isInteger(v) ? String(v) : v.toFixed(d).replace('.', ','))
export const fmtDate = (iso: string, style: 'medium' | 'long' = 'medium') => new Date(iso).toLocaleString('es-ES', { dateStyle: style, timeStyle: 'short' })
export const shortName = (n: string) => {
  const sur = n.split(' ').find((p) => p.length > 1 && p === p.toUpperCase() && /\p{Lu}/u.test(p))
  const s = sur ?? n
  return s.length > 14 ? `${s.slice(0, 13)}…` : s
}
export const quantile = (sorted: number[], q: number) => {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted.length ? sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo) : 0
}
export const median = (values: number[]) => quantile([...values].sort((a, b) => a - b), 0.5)
export const teamColor = (team = '') => {
  const map: [string, string][] = [['mclaren', '#ff8000'], ['red bull', '#3671c6'], ['ferrari', '#e8002d'], ['mercedes', '#27f4d2'], ['aston', '#229971'], ['alpine', '#ff87bc'], ['williams', '#64c4ff'], ['bulls', '#6692ff'], ['sauber', '#52e252'], ['haas', '#b6babd']]
  return map.find(([k]) => team.toLowerCase().includes(k))?.[1] ?? '#8b93a7'
}

export function resolver(aliases: Record<string, string>) {
  return (name: string) => {
    let n = name
    const seen = new Set<string>()
    while (aliases[n] && !seen.has(n)) { seen.add(n); n = aliases[n] }
    return n
  }
}

export type FullSession = Session & { round: Round }
export const allSessions = (data: SeasonData): FullSession[] => data.rounds.flatMap((r) => r.sessions.map((s) => ({ ...s, round: r })))
export const trackName = (s: FullSession) => s.gp || (s.round.number ? s.round.name : '') || `Carrera ${s.round.number}`
export const roundName = (r: { number: number; name: string }) => r.name || `Ronda ${r.number}`

export function modeName(s: Session) {
  if (s.type === 'Contrarreloj') return 'Contrarreloj'
  if (s.gameMode !== null && s.gameMode !== undefined) {
    const name = MODES[s.gameMode]
    if (s.online && !/online|Multijugador/i.test(name ?? '')) return name ? `Multijugador, ${name}` : 'Multijugador'
    return name ?? (s.online ? 'Multijugador' : 'Un jugador')
  }
  // un CSV no dice la modalidad
  return s.results.filter((r) => r.human).length >= 2 ? 'Multijugador' : 'Sin datos'
}

/** Jugadores de la temporada; primero quien usa este equipo (lo dice la telemetría). */
export function players(data: SeasonData) {
  const res = resolver(data.aliases)
  const count = new Map<string, number>()
  for (const s of allSessions(data)) {
    for (const r of s.results) if (r.human) count.set(res(r.driver), (count.get(res(r.driver)) ?? 0) + 1)
    if (s.player) count.set(res(s.player), (count.get(res(s.player)) ?? 0) + 100)
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([n]) => n)
}
export const pickMe = (data: SeasonData, chosen: string) => {
  const names = players(data)
  return names.includes(chosen) ? chosen : names[0] ?? ''
}
export function myResult(s: Session, me: string, res: (n: string) => string): Result | undefined {
  return s.results.find((r) => res(r.driver) === me) ?? (s.player ? s.results.find((r) => res(r.driver) === res(s.player!)) : undefined)
}

export const load = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback } catch { return fallback }
}
export const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))
