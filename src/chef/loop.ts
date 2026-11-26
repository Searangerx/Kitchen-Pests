// His station loop (restaurant): walk-in -> prep table -> range -> dish pit -> pass -> dry storage. Plain code, no
// engine imports, so the chain rules (../chains/) and the simulations can read the stops too; ./shared.ts re-exports it.
import { yawDegrees } from './nav'

export type Waypoint = { x: number; z: number; pause?: number; face?: { x: number; z: number }; label?: string }
export const CHEF_LOOP: Waypoint[] = [
  { x: 14, z: 14, pause: 5, face: { x: 2, z: 14 }, label: 'walk-in' },
  { x: 60, z: 24, pause: 6, face: { x: 60, z: 36 }, label: 'prep table' },
  { x: 96, z: 24 },
  { x: 96, z: 74 },
  { x: 55, z: 74, pause: 8, face: { x: 55, z: 88 }, label: 'range' },
  { x: 100, z: 74 },
  { x: 106, z: 44, pause: 6, face: { x: 121, z: 44 }, label: 'dish pit' },
  { x: 96, z: 24 },
  { x: 70, z: 18, pause: 5, face: { x: 70, z: 6.8 }, label: 'pass' },
  { x: 20, z: 24 },
  { x: 20, z: 60, pause: 5, face: { x: 7, z: 60 }, label: 'dry storage' },
  { x: 20, z: 24 }
]

/** A station by label, as a stop: where he stands and the yaw he faces there. Throws on a typo (at load time). */
export function stationStop(label: string) {
  const w = CHEF_LOOP.find((p) => p.label === label)
  if (!w) throw new Error(`no station "${label}" on CHEF_LOOP`)
  return { x: w.x, z: w.z, yaw: w.face ? yawDegrees(w, w.face) : 0 }
}

/** Index of a station on CHEF_LOOP, or -1. */
export const stationIndex = (label: string) => CHEF_LOOP.findIndex((p) => p.label === label)
