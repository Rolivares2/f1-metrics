export interface TracePoint { dist: number; time: number; speed: number; [field: string]: number }
export function toPoints(trace: { fields: string[]; samples: number[][] }): TracePoint[]
export function at(points: TracePoint[], dist: number): TracePoint
export function deltaSeries(a: TracePoint[], b: TracePoint[], step?: number): [number, number][]
export function fmtDelta(v: number): string
export function mountTrackMap(
  el: HTMLElement,
  laps: { name: string; color: string; points: TracePoint[] }[],
  options?: { sector2?: number; sector3?: number; onMove?: (d: number) => void },
): { set(d: number): void } | null
