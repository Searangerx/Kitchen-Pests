// Chef path-finding, used by the server's brain. Plain code, no engine calls, so it can be tested
// outside the scene. The floor map comes from ./navgrid.ts (generated from the real furniture); this file grows
// every obstacle by the chef's body radius, then finds the shortest 8-way route (A*) and straightens it.
import { NAV, NAV_BLOCKED_HEX } from './navgrid'

export type Point = { x: number; z: number }

export function yawDegrees(from: Point, to: Point) {
  return (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI
}

/** Signed smallest difference b - a, in degrees (-180..180). */
export function angleDiff(a: number, b: number) {
  return ((((b - a) % 360) + 540) % 360) - 180
}

export const NAV_TUNING = {
  bodyRadius: 3.5, // metres: how far his body keeps from furniture
  // metres: if the goal is just off the walkable map (a station by the counter, inside his body margin) he may step this
  // far to reach it, but only across floor with no furniture on it (the hop used to go anywhere within 7 m,
  // so a chase stepped into the dry-storage racks after a player on a shelf)
  finalHop: 7
}
// (owner: "chased me through the pantry"): findPath used to fall back to a straight line whenever A* found
// no route, which happened every time the goal's nearest walkable cell was in a pocket he can't get to (the corner
// behind the dry-storage racks, x 7-14 z 83-88: players squeeze in past the stock, his body doesn't). He then walked
// straight through the racks. Now the goal is the nearest cell in HIS part of the floor, and nothing falls back to a
// straight line.

const W = NAV.w
const H = NAV.h
const C = NAV.cell

// ---- the walkable map ----
const raw = new Uint8Array(W * H)
for (let i = 0; i < NAV_BLOCKED_HEX.length; i++) {
  const v = parseInt(NAV_BLOCKED_HEX[i], 16)
  for (let b = 0; b < 4; b++) if (i * 4 + b < raw.length) raw[i * 4 + b] = (v >> b) & 1
}
const blocked = new Uint8Array(W * H)
{
  const r = Math.ceil(NAV_TUNING.bodyRadius / C)
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      if (!raw[z * W + x]) continue
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r) continue
          const nx = x + dx
          const nz = z + dz
          if (nx >= 0 && nx < W && nz >= 0 && nz < H) blocked[nz * W + nx] = 1
        }
    }
}

const cellOf = (p: Point) => ({
  x: Math.min(W - 1, Math.max(0, Math.floor((p.x - NAV.x0) / C))),
  z: Math.min(H - 1, Math.max(0, Math.floor((p.z - NAV.z0) / C)))
})
const centre = (x: number, z: number): Point => ({ x: NAV.x0 + (x + 0.5) * C, z: NAV.z0 + (z + 0.5) * C })
const free = (x: number, z: number) => x >= 0 && x < W && z >= 0 && z < H && !blocked[z * W + x]
const outside = (p: Point) => p.x < NAV.x0 || p.z < NAV.z0 || p.x >= NAV.x0 + W * C || p.z >= NAV.z0 + H * C

// ---- connected regions of the walkable map (4-way: the same as A*'s 8-way moves with no corner cutting) ----
const region = new Int32Array(W * H).fill(-1)
{
  let n = 0
  const stack: number[] = []
  for (let i = 0; i < W * H; i++) {
    if (blocked[i] || region[i] >= 0) continue
    region[i] = n
    stack.push(i)
    while (stack.length) {
      const k = stack.pop()!
      const x = k % W
      const z = (k - x) / W
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx
        const nz = z + dz
        if (!free(nx, nz) || region[nz * W + nx] >= 0) continue
        region[nz * W + nx] = n
        stack.push(nz * W + nx)
      }
    }
    n++
  }
}

export function isWalkable(p: Point) {
  const c = cellOf(p)
  return free(c.x, c.z)
}

/** True if no furniture at all (the map before his body margin) stands anywhere on a straight line from a to b. */
export function clearOfFurniture(a: Point, b: Point) {
  const d = Math.hypot(b.x - a.x, b.z - a.z)
  const steps = Math.max(1, Math.ceil(d / (C * 0.5)))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    const c = cellOf(q)
    if (outside(q) || raw[c.z * W + c.x]) return false
  }
  return true
}

/** The nearest walkable cell to a point (ring search); in: only cells of that region (-1: any). */
function nearestFree(p: Point, inRegion = -1): { x: number; z: number } | null {
  const ok = (x: number, z: number) => free(x, z) && (inRegion < 0 || region[z * W + x] === inRegion)
  const c = cellOf(p)
  if (ok(c.x, c.z)) return c
  for (let r = 1; r < Math.max(W, H); r++) {
    let best: { x: number; z: number } | null = null
    let bestD = Infinity
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || !ok(c.x + dx, c.z + dz)) continue
        const q = centre(c.x + dx, c.z + dz)
        const d = Math.hypot(q.x - p.x, q.z - p.z)
        if (d < bestD) {
          bestD = d
          best = { x: c.x + dx, z: c.z + dz }
        }
      }
    if (best) return best
  }
  return null
}

/** True if a straight walk from a to b stays on walkable floor. */
export function clearLine(a: Point, b: Point) {
  const d = Math.hypot(b.x - a.x, b.z - a.z)
  const steps = Math.max(1, Math.ceil(d / (C * 0.5)))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    if (!isWalkable({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false
  }
  return true
}

// ---- A* (8-way, no corner cutting) with a small binary heap ----
const gScore = new Float32Array(W * H)
const came = new Int32Array(W * H)
const stamp = new Uint32Array(W * H)
const closed = new Uint32Array(W * H)
let run = 0
const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
]

function astar(s: { x: number; z: number }, g: { x: number; z: number }): number[] | null {
  run++
  const start = s.z * W + s.x
  const goal = g.z * W + g.x
  const heap: [number, number][] = [] // [f, index]
  const push = (f: number, i: number) => {
    heap.push([f, i])
    let k = heap.length - 1
    while (k > 0) {
      const p = (k - 1) >> 1
      if (heap[p][0] <= heap[k][0]) break
      ;[heap[p], heap[k]] = [heap[k], heap[p]]
      k = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let k = 0
      for (;;) {
        const l = 2 * k + 1
        const r = l + 1
        let m = k
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === k) break
        ;[heap[m], heap[k]] = [heap[k], heap[m]]
        k = m
      }
    }
    return top
  }
  const h = (i: number) => {
    const dx = Math.abs((i % W) - g.x)
    const dz = Math.abs(Math.floor(i / W) - g.z)
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)
  }
  stamp[start] = run
  gScore[start] = 0
  came[start] = -1
  push(h(start), start)
  while (heap.length) {
    const [, cur] = pop()
    if (cur === goal) {
      const out: number[] = []
      for (let i = cur; i !== -1; i = came[i]) out.push(i)
      return out.reverse()
    }
    if (closed[cur] === run) continue
    closed[cur] = run
    const cx = cur % W
    const cz = Math.floor(cur / W)
    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx
      const nz = cz + dz
      if (!free(nx, nz)) continue
      if (dx && dz && (!free(cx + dx, cz) || !free(cx, cz + dz))) continue // no squeezing past corners
      const n = nz * W + nx
      const tentative = gScore[cur] + cost
      if (stamp[n] === run && tentative >= gScore[n]) continue
      stamp[n] = run
      gScore[n] = tentative
      came[n] = cur
      push(tentative + h(n), n)
    }
  }
  return null
}

/** Same part of the floor (he can walk from one to the other). */
export function sameRegion(a: Point, b: Point) {
  const ca = cellOf(a)
  const cb = cellOf(b)
  return free(ca.x, ca.z) && free(cb.x, cb.z) && region[ca.z * W + ca.x] === region[cb.z * W + cb.x]
}

/**
 * A walkable route from `from` to `to`, as corner points ending at `to`, or as close as he can get without going
 * through furniture: the nearest spot in the part of the floor he's on, plus a short hop off the map only where no
 * furniture stands (NAV_TUNING.finalHop). Straight-line only when the line itself is clear.
 */
export function findPath(from: Point, to: Point): Point[] {
  if (isWalkable(from) && isWalkable(to) && sameRegion(from, to) && clearLine(from, to)) return [{ x: to.x, z: to.z }]
  const s = nearestFree(from)
  if (!s) return [{ x: from.x, z: from.z }] // no floor at all (can't happen): stay put
  const home = region[s.z * W + s.x]
  const g = nearestFree(to, home) // in his part of the floor: never the far side of the racks
  if (!g) return [centre(s.x, s.z)]
  const cells = astar(s, g)
  if (!cells) return [centre(s.x, s.z)] // can't happen (same region); never a straight line through furniture
  const pts = cells.map((i) => centre(i % W, Math.floor(i / W)))
  // the goal itself: walkable (and his), or a short hop across open floor; else the nearest spot he can stand on
  const last = pts[pts.length - 1]
  const goalCell = cellOf(to)
  const reachable =
    (free(goalCell.x, goalCell.z) && region[goalCell.z * W + goalCell.x] === home) ||
    (Math.hypot(to.x - last.x, to.z - last.z) <= NAV_TUNING.finalHop && clearOfFurniture(last, to))
  if (reachable) pts.push({ x: to.x, z: to.z })
  // straighten: from each kept point, jump to the farthest point still in clear sight
  const out: Point[] = []
  let anchor: Point = isWalkable(from) ? from : pts[0]
  if (!isWalkable(from)) out.push(pts[0])
  let i = 0
  while (i < pts.length - 1) {
    let j = pts.length - 1
    while (j > i + 1 && !clearLine(anchor, pts[j])) j--
    out.push(pts[j])
    anchor = pts[j]
    i = j
  }
  if (!out.length) out.push(pts[pts.length - 1])
  return out
}
