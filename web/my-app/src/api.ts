import type { Season, SeasonData, Telemetry, Trace } from './types'

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`)
  return data as T
}

export const api = {
  seasons: () => req<Season[]>('GET', '/api/seasons'),
  season: (id: number) => req<SeasonData>('GET', `/api/seasons/${id}`),
  createSeason: (name: string) => req<{ id: number }>('POST', '/api/seasons', { name }),
  updateSeason: (id: number, patch: { name?: string; finished?: boolean; pointsSystem?: string }) => req('PATCH', `/api/seasons/${id}`, patch),
  deleteSeason: (id: number) => req('DELETE', `/api/seasons/${id}`),
  importCsv: (id: number, payload: { filename: string; lastModified: number; content: string }) =>
    req<{ status: string; type?: string; roundNumber?: number; message?: string }>('POST', `/api/seasons/${id}/import`, payload),
  setAlias: (id: number, from: string, to: string) => req('POST', `/api/seasons/${id}/aliases`, { from, to }),
  updateRound: (id: number, patch: { name?: string; move?: 'up' | 'down' }) => req('PATCH', `/api/rounds/${id}`, patch),
  updateSession: (id: number, patch: { type?: string; roundId?: number }) => req('PATCH', `/api/sessions/${id}`, patch),
  deleteSession: (id: number) => req('DELETE', `/api/sessions/${id}`),
  telemetry: (id: number) => req<Telemetry>('GET', `/api/sessions/${id}/telemetry`),
  trace: (id: number, car: number, lap: number) => req<Trace>('GET', `/api/sessions/${id}/traces/${car}/${lap}`),
  liveSettings: (patch: { activeSeason?: number; capture?: boolean }) => req('PATCH', '/api/live/settings', patch),
}
