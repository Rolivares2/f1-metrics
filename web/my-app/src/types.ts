// Formas de las respuestas de la API (app/api.py).
export interface Season { id: number; name: string; rounds: number; finished: number; pointsSystem: string }

export interface Result {
  id: number; pos: number; driver: string; team: string; grid: number; stops: number
  best: string; bestMs: number | null; time: string; status: string; points: number; human: boolean
}
export interface Incident { time: string; lap: number; driver: string; team: string; incident: string; penalty: string }
export interface Session {
  id: number; roundId: number; type: string; sourceFile: string; playedAt: string; telemetry: number
  gp: string | null; circuit: string | null; gameMode: number | null; online: number | null; player: string | null
  results: Result[]; incidents: Incident[]
}
export interface Round { id: number; number: number; name: string; sessions: Session[] }

export interface Cell { points: number; parts: { type: string; pos: number; grid: number; status: string; points: number }[] }
export interface DriverStanding {
  name: string; team: string; human: boolean; cells: (Cell | null)[]; cum: number[]; rankAt: number[]
  total: number; wins: number; podiums: number; rank: number
}
export interface TeamStanding { name: string; points: number[]; total: number; rank: number }
export interface Standings {
  rounds: { id: number; number: number; name: string }[]
  drivers: DriverStanding[]
  teams: TeamStanding[]
}
export interface SeasonData {
  season: { id: number; name: string }
  rounds: Round[]
  aliases: Record<string, string>
  standings: Standings
}

export interface TelDriver {
  car: number; driver: string; team: string; isPlayer: number; ai: number; position: number; laps: number
  grid: number; points: number; stops: number; bestMs: number; penaltySecs: number
}
export interface Lap {
  car: number; lap: number; time: number; s1: number; s2: number; s3: number; valid: number; position: number | null
  compound: number; tyreAge: number | null; fuel: number | null; ers: number | null; topSpeed: number | null
  pit: number; wear: number | null; assists: Record<string, number> | null
}
export interface Stint { car: number; stint: number; startLap: number; endLap: number; compound: number }
export interface RaceEvent {
  time: number; lap: number; code: string; car: number | null; other: number | null; text?: string
  data: Record<string, number>
}
export type CarValues = { car: number; tyresWear: number[] } & Record<string, number | number[]>
export interface Telemetry {
  session: { id: number; type: string; circuit: string; gp: string; totalLaps: number; trackLength: number; aiDifficulty: number }
  info: Record<string, number>
  drivers: TelDriver[]
  laps: Lap[]
  stints: Stint[]
  events: RaceEvent[]
  weather: { weather: number; trackTemp: number; airTemp: number }[]
  setups: (Record<string, number> & { car: number })[]
  damage: CarValues[]
  traces: { car: number; lap: number; samples: number }[]
}
export interface Trace { fields: string[]; samples: number[][] }

export interface LiveCar {
  pos: number; driver: string; team: string; human: boolean; lap: number; last: string; best: string; gap: string
  compound: number; tyreAge: number | null; stops: number; inPit: boolean; penalties: number; out: boolean
}
export interface LiveState {
  listening: boolean; receiving: boolean; warning: string | null; activeSeason: number | null; capture: boolean
  lastSaved: { gp: string; type: string } | null
  live: null | {
    saved: boolean
    session: null | { gp: string; sessionType: number; totalLaps: number; trackTemp: number; airTemp: number; safetyCar: number }
    cars: LiveCar[]
    events: { code: string; lap: number; driver: string }[]
  }
}
