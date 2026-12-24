import { api } from './api'
import { useApp } from './context'
import { fmtDate, trackName, type FullSession } from './data'

/** Pide confirmación y elimina la sesión. Devuelve `true` si se borró. */
export function useDeleteSession() {
  const { ask, run } = useApp()
  return async (s: FullSession, beforeDelete?: () => void) => {
    const ok = await ask({
      title: '¿Eliminar la sesión?',
      message: `${trackName(s)} · ${s.type} · ${fmtDate(s.playedAt)}. Sus resultados y su telemetría se borran y dejan de contar en la temporada. No se puede deshacer.`,
      ok: 'Eliminar', danger: true,
    })
    if (ok === null) return false
    beforeDelete?.()
    await run(() => api.deleteSession(s.id))
    return true
  }
}
