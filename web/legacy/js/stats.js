// Estadísticas de un piloto en una o varias temporadas (cálculo puro, sin interfaz).

/**
 * seasons: [{ data: { aliases, rounds, standings }, finished, me }]
 * Victorias, podios, poles, vueltas rápidas y posición media cuentan carreras largas.
 */
export function careerStats(seasons) {
  const t = { races: 0, wins: 0, podiums: 0, poles: 0, fastest: 0, titles: 0, points: 0, avg: null, retirements: 0, sprintWins: 0, finishedSeasons: 0 };
  const positions = [];
  for (const { data, finished, me } of seasons) {
    const resolve = (name) => { let n = name; const seen = new Set(); while (data.aliases[n] && !seen.has(n)) { seen.add(n); n = data.aliases[n]; } return n; };
    const standing = data.standings.drivers.find((d) => d.name === me);
    t.points += standing?.total ?? 0;
    if (finished) {
      t.finishedSeasons++;
      if (standing?.rank === 1) t.titles++;
    }
    for (const session of data.rounds.flatMap((r) => r.sessions)) {
      if (session.type !== 'Carrera' && session.type !== 'Sprint') continue;
      const r = session.results.find((x) => resolve(x.driver) === me);
      if (!r) continue;
      const done = r.status === 'FIN';
      if (!done) t.retirements++;
      if (session.type === 'Sprint') { if (done && r.pos === 1) t.sprintWins++; continue; }
      t.races++;
      if (r.grid === 1) t.poles++;
      const best = Math.min(...session.results.map((x) => x.bestMs ?? Infinity));
      if (r.bestMs !== null && r.bestMs === best) t.fastest++;
      if (!done) continue;
      positions.push(r.pos);
      if (r.pos === 1) t.wins++;
      if (r.pos <= 3) t.podiums++;
    }
  }
  if (positions.length) t.avg = positions.reduce((a, v) => a + v, 0) / positions.length;
  return t;
}
