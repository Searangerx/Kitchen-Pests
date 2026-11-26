// Mouse-hole burrows (owner request): every mouse hole leads into a small nook you can stand in and
// hide. Inside, 1-2 labelled pipe pads lead to other holes.
//
// Carved nooks (holes with `nook`): real rooms behind the hole, built into the counter (or the alley crate) by
// art/p3_nooks.py (a little door, no peep windows, pipes modelled on the back wall). You walk in and out through the opening and can look out at the kitchen; the counter hides you from
// the chef's sight ray once you're past the mouth. Inside them the camera goes first person (NOOK_FIRST_PERSON).
// The two high shelf holes open into big tins on their shelves (also art/p_nooks.py, TINS).
// Loft nooks (a hole without `nook`; none at the moment, kept as a fallback): code-built rooms in a row ABOVE the
// kitchen ceiling (floor y 52), out of sight and reach. Stepping in and back out of the lit mouth is a short fade.
//
// Pipes: walk into a pipe mouth on the nook's back wall: fade, then the camera pulls back into the kitchen and follows a puff of dust running through the
// wall/under the floor to the far hole, pushes in on it, fades, and you're in that hole's nook. The avatar is already
// there while the camera plays, so nobody sees the teleport.
// Local to each client; nothing here is synced. Nothing here has been seen in-world yet: every number is a first guess.
import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  MeshCollider,
  Material,
  TextShape,
  Billboard,
  BillboardMode,
  VirtualCamera,
  MainCamera,
  CameraModeArea,
  CameraType
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { burst } from './fx'
import { sfx } from './sfx'
import { intro } from './intro'
import { liftHeld } from './updraft'
import { freeze as holdFreeze, unfreeze as dropFreeze } from './freeze'
import { ChefState } from './chef/shared'

// ---- Holes ----
// normal: which way the mouth faces (into the room). to: the holes its nook's pipes lead to (1 or 2).
// label: the name on signs. out: how far in front of the hole you come out (default HOLE_EXIT_DISTANCE).
// nook: a carved nook behind the hole: into = hole -> the room's front wall, depth = the room's length (metres);
// width/height (default NOOK_ROOM), shift = the room's centre across the mouth (u: +x for a hole facing +-z, +z for
// one facing +-x), lift = the floor inside above the hole's base, pads = smaller pipe pads for a narrow room. Keep in step with NOOKS / ALLEY / TINS in art/p3_nooks.py.
type NookSpec = { into: number; depth: number; width?: number; height?: number; shift?: number; lift?: number; pads?: { apart: number; back: number; size: number; sign: number; board: number } }
type Hole = { normal: Vector3; label: string; to: string[]; out?: number; nook?: NookSpec }
const TIN_PADS = { apart: 0.72, back: 0.75, size: 0.75, sign: 1.95, board: 1.1 } // two small pipes side by side across a tin
export const HOLES: Record<string, Hole> = {
  'Hole Front': { normal: Vector3.create(0, 0, 1), label: 'PASS - RIGHT', to: ['Hole Back', 'Hole Back Right'], nook: { into: 0.68, depth: 6.5 } },
  'Hole Corner': { normal: Vector3.create(0, 0, 1), label: 'PASS - LEFT', to: ['Hole Back Right', 'Hole Pass Shelf'], nook: { into: 0.68, depth: 6.5 } },
  'Hole Back': { normal: Vector3.create(0, 0, -1), label: 'LINE - LEFT', to: ['Hole Front', 'Hole Left'], nook: { into: 0.68, depth: 7 } },
  'Hole Back Right': { normal: Vector3.create(0, 0, -1), label: 'LINE - RIGHT', to: ['Hole Corner', 'Hole Right'], nook: { into: 0.68, depth: 7 } },
  'Hole Left': { normal: Vector3.create(1, 0, 0), label: 'LEFT COUNTER', to: ['Hole Right', 'Hole Back'], nook: { into: 0.68, depth: 6.5 } },
  'Hole Right': { normal: Vector3.create(-1, 0, 0), label: 'DISH PIT', to: ['Hole Left', 'Hole Back Right'], nook: { into: 0.68, depth: 6.5 } },
  'Hole Alley': { normal: Vector3.create(1, 0, 0), label: 'ALLEY', to: ['Hole Left', 'Hole Right'], nook: { into: 0.38, depth: 6 } }, // the crate
  // the tins on the shelves: the red one on the pass, the blue one on the high shelf over the line (mouth along the shelf)
  'Hole Pass Shelf': {
    normal: Vector3.create(0, 0, 1), label: 'PASS SHELF', to: ['Hole Line Shelf', 'Hole Corner'],
    nook: { into: 0.28, depth: 5.6, width: 2.9, height: 3.25, lift: 0.05, pads: TIN_PADS }
  },
  'Hole Line Shelf': {
    normal: Vector3.create(1, 0, 0), label: 'HIGH SHELF', to: ['Hole Pass Shelf', 'Hole Back'], out: 1.2,
    nook: { into: 0.28, depth: 5.6, width: 2.8, height: 3.05, shift: -0.4, lift: 0.05, pads: TIN_PADS }
  }
}

// ---- Tunables ----
const HOLE_RADIUS = 1.2 // how close to a hole's mouth (metres) before you go in
const HOLE_EXIT_DISTANCE = 2.5 // where you come out in front of a hole
const NOOK = { w: 6, d: 7, h: 4.5, wall: 0.3 } // loft nooks: inside size (x, z, height); player-sized, like the holes
const NOOK_ROOM = { w: 6, h: 4.4 } // carved nooks: width and height (art/p_nooks.py ROOM_W, ROOM_H)
const NOOK_FIRST_PERSON = true // force first person inside carved nooks (easier to look out through the hole)
const NOOK_ROW = { x0: 24, step: 10, z: 48, y: 52 } // loft nook i sits at x0 + i*step, z, floor top at y
// Pipe mouths (modelled by art/p3_nooks.py pipes()): trigger radius, the trigger's distance off the back wall (just
// inside the mouth), x off centre, the sign board's height over the floor and its width.
const PAD = { radius: 0.7, back: 0.9, apart: 1.5, sign: 3.38, board: 2.27 }
const MOUTH_ZONE = 0.9 // walk this close to the nook's mouth wall to go out
const HOP = { fadeOut: 0.18, hold: 0.15, fadeIn: 0.25 }
const PIPE = {
  fadeOut: 0.25,
  hold: 0.1, // black, while the camera cuts to the kitchen and the avatar moves to the far nook
  fadeIn: 0.3,
  lead: 0.35, // look at the source hole before the run starts
  speed: 38, // metres per second through the wall
  minRun: 1.8,
  maxRun: 3.4,
  tail: 0.45, // pushing in on the far hole
  fadeOut2: 0.25,
  black: 0.6, // black while the camera blends back to the player (the hand-back blend is a fixed 0.5 s)
  fadeIn2: 0.3,
  pullBack: 16, // camera distance out from a hole's mouth
  rise: 7, // camera height over the hole
  arc: 9, // extra height mid-run (the "zoom out")
  pushIn: 6, // camera distance from the far mouth at the end
  puffEvery: 0.4,
  deadline: 12 // seconds: hand the camera and controls back whatever happens
}
const KITCHEN_BOX = { x0: 6, x1: 122, z0: 6, z1: 90, y0: 3, y1: 45 } // the camera stays inside the room (and the parcels)
const PUFF = 0.45
const IN_SOUND = { volume: 0.5, pitch: 1.4 } // throw_whoosh, quick and high: in you go
const OUT_SOUND = { volume: 0.6, pitch: 1.2 } // player_land: out you pop
const RUN_SOUND = { volume: 0.35, pitch: 1.8 }

const WOOD = Color4.create(0.34, 0.23, 0.15, 1)
const PLANK = Color4.create(0.26, 0.18, 0.11, 1)
const LIGHT = Color3.create(1, 0.78, 0.48)
const GOLD = Color3.create(1, 0.78, 0.2)

/** Screen fade for the ui (0 clear, 1 black). */
export const tunnelFade = { alpha: 0 }

const log = (msg: string) => console.log(`[burrows] ${msg}`)

// ---- Geometry ----
type Pad = { to: string; at: Vector3; radius?: number }
type Nook = { name: string; root: Vector3; pads: Pad[] } // a loft nook
type Carved = { name: string; hole: Vector3; n: Vector3; side: Vector3; into: number; depth: number; width: number; height: number; shift: number; pads: Pad[] }
const nooks = new Map<string, Nook>()
const carved = new Map<string, Carved>()

function solid(parent: Entity, at: Vector3, size: Vector3, colour: Color4, glow = 0.25) {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: at, scale: size })
  MeshRenderer.setBox(e)
  MeshCollider.setBox(e)
  Material.setPbrMaterial(e, { albedoColor: colour, roughness: 0.95, metallic: 0, emissiveColor: Color3.create(colour.r, colour.g, colour.b), emissiveIntensity: glow })
  return e
}

function glowBox(parent: Entity, at: Vector3, size: Vector3, colour: Color3, intensity: number) {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: at, scale: size })
  MeshRenderer.setBox(e)
  Material.setPbrMaterial(e, { albedoColor: Color4.create(colour.r, colour.g, colour.b, 1), emissiveColor: colour, emissiveIntensity: intensity })
  return e
}

function sign(parent: Entity, at: Vector3, text: string, size: number) {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: at })
  TextShape.create(e, { text, fontSize: size, textColor: Color4.create(1, 0.9, 0.6, 1), outlineWidth: 0.15, outlineColor: Color4.Black() })
  Billboard.create(e, { billboardMode: BillboardMode.BM_Y })
  return e
}

/** The destination, written on the sign board over a pipe mouth (the board and the pipe are in the model). */
function pipeSign(at: Vector3, facing: Vector3, dest: string, boardWidth: number) {
  const s = engine.addEntity()
  // text reads from the side its -z points at: turn +z into the wall
  Transform.create(s, { position: at, rotation: Quaternion.fromLookAt(at, Vector3.create(at.x - facing.x, at.y, at.z - facing.z)) })
  TextShape.create(s, { text: HOLES[dest].label, fontSize: 0.9 * boardWidth, textColor: Color4.create(1, 0.93, 0.72, 1), outlineWidth: 0.2, outlineColor: Color4.create(0.2, 0.1, 0.04, 1) })
}

/** A point in a carved nook: u across the room, v behind the hole, floor height. */
const carvedPoint = (c: Carved, u: number, v: number) =>
  Vector3.create(c.hole.x + c.side.x * u - c.n.x * v, c.hole.y + 0.05, c.hole.z + c.side.z * u - c.n.z * v)

/** Carved nook: the room is in the model (art/p_nooks.py); this adds its pipe pads and the first-person area. */
function buildCarved(name: string, hole: Vector3) {
  const h = HOLES[name]
  const k = h.nook!
  const n = h.normal
  // u runs along +x for a hole facing +-z and along +z for one facing +-x (as in art/p_nooks.py's Frame)
  const side = n.x !== 0 ? Vector3.create(0, 0, 1) : Vector3.create(1, 0, 0)
  const c: Carved = {
    name, hole, n, side, into: k.into, depth: k.depth,
    width: k.width ?? NOOK_ROOM.w, height: k.height ?? NOOK_ROOM.h, shift: k.shift ?? 0, pads: []
  }
  const pad = k.pads ?? { apart: PAD.apart, back: PAD.back, size: 1, sign: PAD.sign, board: PAD.board }
  const to = h.to.slice(0, 2)
  to.forEach((dest, i) => {
    const u = c.shift + (to.length === 1 ? 0 : (i === 0 ? -1 : 1) * pad.apart)
    const at = carvedPoint(c, u, c.into + c.depth - pad.back)
    const board = carvedPoint(c, u, c.into + c.depth - 0.17)
    pipeSign(Vector3.create(board.x, hole.y + pad.sign, board.z), n, dest, pad.board)
    c.pads.push({ to: dest, at, radius: PAD.radius * pad.size })
  })
  if (NOOK_FIRST_PERSON) {
    const len = c.into + c.depth // from the mouth to the back wall
    const mid = carvedPoint(c, c.shift, len / 2)
    const area = engine.addEntity()
    Transform.create(area, { position: Vector3.create(mid.x, hole.y + c.height / 2, mid.z) })
    CameraModeArea.create(area, {
      area: n.x !== 0 ? Vector3.create(len, c.height, c.width) : Vector3.create(c.width, c.height, len),
      mode: CameraType.CT_FIRST_PERSON
    })
  }
  carved.set(name, c)
}

/** Where a player is in a carved nook (null when outside it). */
function inCarved(c: Carved, p: Vector3): { u: number; v: number } | null {
  const dx = p.x - c.hole.x
  const dz = p.z - c.hole.z
  const v = -(dx * c.n.x + dz * c.n.z)
  const u = dx * c.side.x + dz * c.side.z
  if (v < -0.2 || v > c.into + c.depth + 0.3 || Math.abs(u - c.shift) > c.width / 2 + 0.3) return null
  if (p.y < c.hole.y - 0.5 || p.y > c.hole.y + c.height) return null
  return { u, v }
}

/** The carved nook this point is in, and how far past the hole's mouth (metres), for the chef's reach
 *  (chef/brain.ts REACH_IN; the client reports it). Null outside every nook. */
export function nookAt(p: Vector3): { hole: string; deep: number } | null {
  for (const [name, c] of carved) {
    const w = inCarved(c, p)
    if (w) return { hole: name, deep: Math.max(0, w.v) }
  }
  return null
}

/** The middle of a carved nook, facing out through the hole (coming out of a pipe). */
function carvedFromPipe(c: Carved) {
  return { at: carvedPoint(c, c.shift, c.into + c.depth * 0.55), look: Vector3.create(c.hole.x, c.hole.y + 1.2, c.hole.z) }
}

// Loft nook local frame: floor top at y 0, mouth wall at +z, pads by the back wall (-z).
function buildNook(name: string, index: number) {
  const { w, d, h, wall: t } = NOOK
  const root = Vector3.create(NOOK_ROW.x0 + index * NOOK_ROW.step, NOOK_ROW.y, NOOK_ROW.z)
  const e = engine.addEntity()
  Transform.create(e, { position: root })
  solid(e, Vector3.create(0, -0.25, 0), Vector3.create(w + 2 * t, 0.5, d + 2 * t), PLANK) // floor
  solid(e, Vector3.create(0, h + t / 2, 0), Vector3.create(w + 2 * t, t, d + 2 * t), WOOD, 0.15) // roof
  solid(e, Vector3.create(-(w + t) / 2, h / 2, 0), Vector3.create(t, h, d), WOOD)
  solid(e, Vector3.create((w + t) / 2, h / 2, 0), Vector3.create(t, h, d), WOOD)
  solid(e, Vector3.create(0, h / 2, -(d + t) / 2), Vector3.create(w + 2 * t, h, t), WOOD)
  solid(e, Vector3.create(0, h / 2, (d + t) / 2), Vector3.create(w + 2 * t, h, t), WOOD)
  // The mouth: kitchen light coming in through the hole.
  glowBox(e, Vector3.create(0, 0.85, d / 2 - 0.02), Vector3.create(1.4, 1.7, 0.04), LIGHT, 2.5)
  glowBox(e, Vector3.create(0, 0.01, d / 2 - 0.6), Vector3.create(1.4, 0.02, 1.2), LIGHT, 0.6) // its light on the floor
  sign(e, Vector3.create(0, 2.3, d / 2 - 0.3), `OUT\n${HOLES[name].label}`, 2.4)
  // Pipe pads: a dark pipe opening in the floor with a gold rim, and where it goes.
  const pads: Pad[] = []
  const to = HOLES[name].to.slice(0, 2)
  to.forEach((dest, i) => {
    const x = to.length === 1 ? 0 : (i === 0 ? -1 : 1) * PAD.apart
    const at = Vector3.create(x, 0, -d / 2 + PAD.back)
    sign(e, Vector3.create(at.x, 2.4, at.z), `PIPE TO
${HOLES[dest].label}`, 2)
    pads.push({ to: dest, at: Vector3.add(root, at) })
  })
  nooks.set(name, { name, root, pads })
}

const nookPoint = (n: Nook, x: number, z: number) => Vector3.create(n.root.x + x, n.root.y + 0.05, n.root.z + z)

// ---- Where things are ----
function holePos(name: string): Vector3 | null {
  const e = engine.getEntityOrNullByName(name)
  return e ? Transform.get(e).position : null
}

/** Standing in front of a hole, facing into the kitchen. */
export function holeFront(name: string): { at: Vector3; look: Vector3 } | null {
  const h = holePos(name)
  if (!h) return null
  const n = HOLES[name].normal
  const out = HOLES[name].out ?? HOLE_EXIT_DISTANCE
  const at = Vector3.create(h.x + n.x * out, h.y, h.z + n.z * out)
  return { at, look: Vector3.create(at.x + n.x * 6, at.y + 1.8, at.z + n.z * 6) }
}

/** Just inside a nook's mouth, facing in (coming in from the kitchen). */
function nookFromMouth(n: Nook) {
  return { at: nookPoint(n, 0, NOOK.d / 2 - 2), look: nookPoint(n, 0, -NOOK.d / 2) }
}
/** The middle of a nook, facing the mouth (coming out of a pipe). */
function nookFromPipe(n: Nook) {
  return { at: nookPoint(n, 0, 0.3), look: Vector3.add(nookPoint(n, 0, NOOK.d / 2), Vector3.create(0, 1, 0)) }
}

// ---- Moving the player ----
function phase(): string {
  for (const [, st] of engine.getEntitiesWith(ChefState)) return st.phase
  return 'lobby'
}
const ending = () => ['won', 'lost'].includes(phase())

function move(to: { at: Vector3; look: Vector3 }) {
  movePlayerTo({ newRelativePosition: to.at, cameraTarget: to.look, duration: 0 }).catch((e) => log(`move failed: ${e}`))
}
// (the intro and the ending hold their own freeze reasons: ./freeze.ts)
const freeze = () => holdFreeze('burrow')
const unfreeze = () => dropFreeze('burrow')

type Hop = { kind: 'hop'; t: number; moved: boolean; to: { at: Vector3; look: Vector3 }; out: boolean } // out: into the kitchen
type Pipe = {
  kind: 'pipe'
  t: number
  from: string
  to: string
  path: Vector3[]
  lengths: number[]
  total: number
  run: number
  moved: boolean
  released: boolean
  nextPuff: number
  camAt: Vector3
}
let busy: Hop | Pipe | null = null

let cam: Entity | null = null
let marker: Entity | null = null // what the camera looks at: the runner in the wall

function hop(to: { at: Vector3; look: Vector3 }, out: boolean, puffAt?: Vector3) {
  if (busy) return
  freeze()
  if (puffAt) {
    burst('dust', puffAt, PUFF)
    sfx('throw_whoosh', puffAt, IN_SOUND)
  }
  busy = { kind: 'hop', t: 0, moved: false, to, out }
}

/** The run through the wall: down from the source mouth, under the floor, up into the far mouth. */
function pipePath(from: string, to: string): Vector3[] | null {
  const a = holePos(from)
  const b = holePos(to)
  if (!a || !b) return null
  const inside = (h: Vector3, n: Vector3) => Vector3.create(h.x - n.x * 0.6, h.y + 0.5, h.z - n.z * 0.6)
  const pa = inside(a, HOLES[from].normal)
  const pb = inside(b, HOLES[to].normal)
  const pts = [pa]
  if (pa.y > 1.5) pts.push(Vector3.create(pa.x, 0.3, pa.z))
  if (pb.y > 1.5) pts.push(Vector3.create(pb.x, 0.3, pb.z))
  pts.push(pb)
  return pts
}

function pipe(from: string, to: string) {
  if (busy) return
  const path = pipePath(from, to)
  if (!path || (!nooks.get(to) && !carved.get(to))) return
  const lengths = path.slice(1).map((p, i) => Vector3.distance(path[i], p))
  const total = lengths.reduce((s, l) => s + l, 0)
  const run = Math.min(PIPE.maxRun, Math.max(PIPE.minRun, total / PIPE.speed))
  freeze()
  const p = Transform.get(engine.PlayerEntity).position
  sfx('throw_whoosh', p, IN_SOUND)
  log(`pipe: ${from} -> ${to} (${total.toFixed(0)} m, ${run.toFixed(1)} s)`)
  busy = { kind: 'pipe', t: 0, from, to, path, lengths, total, run, moved: false, released: false, nextPuff: 0, camAt: Vector3.Zero() }
}

function along(b: Pipe, u: number): Vector3 {
  let d = Math.max(0, Math.min(1, u)) * b.total
  for (let i = 0; i < b.lengths.length; i++) {
    if (d <= b.lengths[i] || i === b.lengths.length - 1) return Vector3.lerp(b.path[i], b.path[i + 1], b.lengths[i] ? Math.min(1, d / b.lengths[i]) : 1)
    d -= b.lengths[i]
  }
  return b.path[b.path.length - 1]
}

function clampToKitchen(v: Vector3): Vector3 {
  const k = KITCHEN_BOX
  return Vector3.create(Math.min(k.x1, Math.max(k.x0, v.x)), Math.min(k.y1, Math.max(k.y0, v.y)), Math.min(k.z1, Math.max(k.z0, v.z)))
}

/** Out in the room, looking at a hole's mouth. */
function viewOf(name: string, back: number): Vector3 {
  const h = holePos(name) ?? Vector3.Zero()
  const n = HOLES[name].normal
  return clampToKitchen(Vector3.create(h.x + n.x * back, h.y + PIPE.rise, h.z + n.z * back))
}

function setCam(at: Vector3, look: Vector3) {
  if (!cam || !marker) return
  Transform.getMutable(marker).position = look
  const c = Transform.getMutable(cam)
  c.position = at
  c.rotation = Quaternion.fromLookAt(at, look)
}

function stepPipe(b: Pipe, dt: number) {
  const P = PIPE
  const start = P.fadeOut + P.hold + P.fadeIn + P.lead // the runner sets off
  const runEnd = start + b.run
  const tailEnd = runEnd + P.tail
  const blackAt = tailEnd + P.fadeOut2
  const end = blackAt + P.black + P.fadeIn2
  const t = b.t

  if (t < P.fadeOut) tunnelFade.alpha = t / P.fadeOut
  else if (!b.moved) {
    // black: cut the camera into the kitchen at the source hole and move the avatar to the far nook
    b.moved = true
    tunnelFade.alpha = 1
    b.camAt = viewOf(b.from, P.pullBack)
    setCam(b.camAt, b.path[0])
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam! })
    const far = carved.get(b.to)
    move(far ? carvedFromPipe(far) : nookFromPipe(nooks.get(b.to)!))
  } else if (t < P.fadeOut + P.hold) tunnelFade.alpha = 1
  else if (t < P.fadeOut + P.hold + P.fadeIn) tunnelFade.alpha = 1 - (t - P.fadeOut - P.hold) / P.fadeIn
  else if (t < blackAt) tunnelFade.alpha = Math.max(0, (t - tailEnd) / P.fadeOut2)

  if (b.moved && !b.released && t < blackAt) {
    // the shot: the runner moves along the path; the camera arcs from the source view to the far view, then pushes in
    const u = Math.max(0, Math.min(1, (t - start) / b.run))
    const s = u * u * (3 - 2 * u) // ease in and out
    const runner = along(b, s)
    let want: Vector3
    if (t < runEnd) {
      const a = viewOf(b.from, P.pullBack)
      const z = viewOf(b.to, P.pullBack)
      const mid = Vector3.lerp(a, z, s)
      want = clampToKitchen(Vector3.create(mid.x, mid.y + Math.sin(Math.PI * s) * P.arc, mid.z))
    } else want = viewOf(b.to, P.pushIn)
    b.camAt = Vector3.lerp(b.camAt, want, Math.min(1, dt * 6)) // smoothed, so the push-in eases
    setCam(b.camAt, runner)
    if (t >= start && t < runEnd && t >= b.nextPuff) {
      b.nextPuff = t + P.puffEvery
      // a puff of dust where the runner is: out of the wall face, or up through the floorboards
      const n = Vector3.lerp(HOLES[b.from].normal, HOLES[b.to].normal, s)
      const at = Vector3.create(runner.x + n.x * 0.9, Math.max(0.3, runner.y), runner.z + n.z * 0.9)
      burst('dust', at, PUFF)
      sfx('mitts_drag', at, RUN_SOUND)
    }
  }
  if (!b.released && t >= blackAt) {
    // black again: give the camera back (its blend to the player is hidden) and pop out in the far nook
    b.released = true
    tunnelFade.alpha = 1
    const far = holePos(b.to)
    if (far) sfx('player_land', far, OUT_SOUND)
    releaseCam()
  }
  if (b.released) {
    if (t < blackAt + P.black) tunnelFade.alpha = 1
    else tunnelFade.alpha = Math.max(0, 1 - (t - blackAt - P.black) / P.fadeIn2)
  }
  if (t >= end) finish()
}

function releaseCam() {
  const mc = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (mc && mc.virtualCameraEntity === cam) mc.virtualCameraEntity = undefined // never clear a camera the ending set
}

function finish() {
  if (busy?.kind === 'pipe' && !busy.released) releaseCam()
  busy = null
  tunnelFade.alpha = 0
  unfreeze()
}

function stepHop(b: Hop) {
  const t = b.t
  if (t < HOP.fadeOut) tunnelFade.alpha = t / HOP.fadeOut
  else if (!b.moved) {
    b.moved = true
    tunnelFade.alpha = 1
    move(b.to)
  } else if (t < HOP.fadeOut + HOP.hold) tunnelFade.alpha = 1
  else if (t < HOP.fadeOut + HOP.hold + HOP.fadeIn) tunnelFade.alpha = 1 - (t - HOP.fadeOut - HOP.hold) / HOP.fadeIn
  else {
    if (b.out) {
      burst('dust', Vector3.create(b.to.at.x, b.to.at.y + 0.3, b.to.at.z), PUFF)
      sfx('player_land', b.to.at, OUT_SOUND)
    }
    finish()
  }
}

// ---- Setup ----
export function setupBurrows() {
  Object.keys(HOLES)
    .filter((name) => !HOLES[name].nook)
    .forEach((name, i) => buildNook(name, i))

  cam = engine.addEntity()
  marker = engine.addEntity()
  Transform.create(marker, { position: Vector3.create(64, 1, 48) })
  Transform.create(cam, { position: Vector3.create(64, 20, 48) })
  VirtualCamera.create(cam, { lookAtEntity: marker, fov: 60, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })

  // Triggers fire on stepping IN (edge), so landing next to one never sets it off.
  const wasIn = new Set<string>()
  const edge = (key: string, now: boolean) => {
    const fired = now && !wasIn.has(key)
    if (now) wasIn.add(key)
    else wasIn.delete(key)
    return fired
  }

  engine.addSystem((dt) => {
    if (busy) {
      busy.t += dt
      if (busy.t > PIPE.deadline) {
        log('deadline: handing control back')
        finish()
      } else if (busy.kind === 'hop') stepHop(busy)
      else stepPipe(busy, dt)
    }
    const pt = Transform.getOrNull(engine.PlayerEntity)
    if (!pt) return
    const p = pt.position
    const blocked = !!busy || intro.active || ending() || liftHeld()

    for (const name in HOLES) {
      const h = holePos(name)
      if (!h) continue
      // carved nook: walk in and out; only the pads do anything
      if (HOLES[name].nook) {
        if (!carved.has(name)) buildCarved(name, Vector3.clone(h)) // once the hole entity is there
        const c = carved.get(name)!
        const where = inCarved(c, p)
        for (const pad of c.pads) {
          const onPad = !!where && Math.hypot(p.x - pad.at.x, p.z - pad.at.z) <= (pad.radius ?? PAD.radius)
          if (edge(`pad:${name}>${pad.to}`, onPad) && !blocked) pipe(name, pad.to)
        }
        continue
      }
      // loft nook, kitchen side: step up to a hole's mouth to go into its nook
      const nook = nooks.get(name)
      if (!nook) continue
      const n = HOLES[name].normal
      const mouth = Vector3.create(h.x + n.x * 0.6, h.y, h.z + n.z * 0.6)
      const atMouth = Math.hypot(p.x - mouth.x, p.z - mouth.z) <= HOLE_RADIUS && Math.abs(p.y - h.y) <= 1.5
      if (edge(`hole:${name}`, atMouth) && !blocked) {
        log(`into the ${name} nook`)
        hop(nookFromMouth(nook), false, Vector3.create(mouth.x, h.y + 0.3, mouth.z))
      }

      // nook side: is the player in this nook at all?
      const lx = p.x - nook.root.x
      const lz = p.z - nook.root.z
      const inNook = Math.abs(lx) < NOOK.w / 2 + 0.5 && Math.abs(lz) < NOOK.d / 2 + 0.5 && Math.abs(p.y - nook.root.y) < NOOK.h
      const atOut = inNook && lz > NOOK.d / 2 - MOUTH_ZONE && Math.abs(lx) < 1.4
      if (edge(`out:${name}`, atOut) && !blocked) {
        const front = holeFront(name)
        if (front) {
          log(`out of ${name}`)
          hop(front, true)
        }
      }
      for (const pad of nook.pads) {
        const onPad = inNook && Math.hypot(p.x - pad.at.x, p.z - pad.at.z) <= PAD.radius
        if (edge(`pad:${name}>${pad.to}`, onPad) && !blocked) pipe(name, pad.to)
      }
    }
  })
}
