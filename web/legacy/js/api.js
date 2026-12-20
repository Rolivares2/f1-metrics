async function req(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export const api = {
  seasons: () => req('GET', '/api/seasons'),
  telemetry: (id) => req('GET', `/api/sessions/${id}/telemetry`),
  trace: (id, car, lap) => req('GET', `/api/sessions/${id}/traces/${car}/${lap}`),
  liveSettings: (patch) => req('PATCH', '/api/live/settings', patch),
  createSeason: (name) => req('POST', '/api/seasons', { name }),
  renameSeason: (id, name) => req('PATCH', `/api/seasons/${id}`, { name }),
  finishSeason: (id, finished) => req('PATCH', `/api/seasons/${id}`, { finished }),
  deleteSeason: (id) => req('DELETE', `/api/seasons/${id}`),
  season: (id) => req('GET', `/api/seasons/${id}`),
  importCsv: (id, payload) => req('POST', `/api/seasons/${id}/import`, payload),
  setAlias: (id, from, to) => req('POST', `/api/seasons/${id}/aliases`, { from, to }),
  updateRound: (id, patch) => req('PATCH', `/api/rounds/${id}`, patch),
  deleteRound: (id) => req('DELETE', `/api/rounds/${id}`),
  updateSession: (id, patch) => req('PATCH', `/api/sessions/${id}`, patch),
  deleteSession: (id) => req('DELETE', `/api/sessions/${id}`),
};
