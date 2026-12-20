import { createContext, useContext } from 'react'
import type { LiveState, Season, SeasonData } from './types'

export interface DialogRequest {
  title: string
  message?: string
  input?: string
  options?: { value: string; label: string }[]
  ok?: string
  danger?: boolean
}

export interface AppState {
  seasons: Season[]
  seasonId: number | null
  data: SeasonData | null
  me: string
  setMe: (name: string) => void
  setSeasonId: (id: number) => void
  refresh: () => Promise<void>
  /** Ejecuta una acción, muestra el error si falla y recarga. */
  run: (action: () => Promise<unknown>) => Promise<void>
  /** Devuelve el texto elegido, "" si se confirma sin campo, o null si se cancela. */
  ask: (request: DialogRequest) => Promise<string | null>
  toast: (message: string, error?: boolean) => void
}

export const AppContext = createContext<AppState | null>(null)
export const LiveContext = createContext<LiveState | null>(null)

export function useApp() {
  const state = useContext(AppContext)
  if (!state) throw new Error('Falta AppContext')
  return state
}
