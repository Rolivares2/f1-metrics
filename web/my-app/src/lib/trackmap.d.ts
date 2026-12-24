export interface TracePoint { dist: number; time: number; speed: number; x: number; z: number; [field: string]: number }
export interface HeatSegment { from: number; to: number; slope: number }
export interface LossZone { from: number; to: number; lost: number }
export interface MapHandle { set(d: number): void; setCars(places: { x: number; z: number }[]): void }
export function toPoints(trace: { fields: string[]; samples: number[][] }): TracePoint[]
export function at(points: TracePoint[], dist: number): TracePoint
export function atTime(points: TracePoint[], ms: number): TracePoint
export function deltaSeries(a: TracePoint[], b: TracePoint[], step?: number): [number, number][]
export function heatSegments(a: TracePoint[], b: TracePoint[], step?: number): HeatSegment[]
export function lossZones(a: TracePoint[], b: TracePoint[], options?: { window?: number; step?: number; min?: number; count?: number }): LossZone[]
export function fmtDelta(v: number): string
export function mountTrackMap(
  el: HTMLElement,
  laps: { name: string; color: string; points: TracePoint[] }[],
  options?: { sector2?: number; sector3?: number; onMove?: (d: number) => void; replay?: boolean; heat?: HeatSegment[] },
): MapHandle | null
