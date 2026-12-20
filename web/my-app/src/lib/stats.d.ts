import type { SeasonData } from '../types'

export interface CareerStats {
  races: number; wins: number; podiums: number; poles: number; fastest: number; titles: number
  points: number; avg: number | null; retirements: number; sprintWins: number; finishedSeasons: number
}
export function careerStats(seasons: { data: SeasonData; finished: boolean; me: string }[]): CareerStats
