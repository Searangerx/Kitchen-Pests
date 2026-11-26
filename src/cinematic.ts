// The intro cinematic, on each player's own screen. Reworked with the owner, about 27 s; every narrator
// line teaches one rule, and it never shows how a trap pays off (finding that out is the game):
//   1. the kitchen: from the floor (his foot stomps past: you're tiny, unsaid) up over the whole room
//      "Rule one: never let him see you."
//   2. caught in the act: a tiny human tampers with one trap station (STATIONS: sink, pepper mill or walk-in, one in this
//      fight's set when there is one); the chef notices, traps him under a bucket...
//   3. ...and throws him out of the window onto the alley bin; he hops down and runs into the alley mouse hole
//      "Get caught and you're out. Mouse holes lead back in."
//   4. the last straw: the chef fuming at the window, seen from outside
//      "A few more disasters and he'll quit..."
//   5. back to the player at their mouse hole, with the goal card ("...and the kitchen is OURS!"); then the clock
//      starts (intro.ts sends "ready").
// The narrator is Nigel (src/narrator-lines.ts, art/narrator/voice/); the chef's lines are his own voice.
// Everyone arrives at a different time while the real chef is shared, so this uses a LOCAL stand-in chef and NPC;
// the real chef is hidden on this screen while it plays (chef/client.ts reads intro.active).
// SKIP (ui.tsx) jumps straight to the end. The goal card waits for GOT IT / E (closeGoalCard). Camera spots and timings are tuned in SHOTS / STATIONS / STAGE.
import {
  engine,
  Entity,
  Transform,
  GltfContainer,
  Animator,
  Tween,
  EasingFunction,
  VirtualCamera,
  MainCamera,
  PlayerIdentityData,
  inputSystem,
  InputAction,
  PointerEventType
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { ChefState, ChainState, TOSS_SPOT, GRAB, grabFor, hitsToWin, yawDegrees, angleDiff } from './chef/shared'
import { findPath, Point } from './chef/nav'
import { INTRO_VOICE } from './chef/voice-lines'
import type { VoiceLine } from './chef/voice-lines'
import { NARRATOR } from './narrator-lines'
import type { NarratorLine } from './narrator-lines'
import { talkStates, playBody, showMouth } from './chef/mouth'
import { makePest, pestClip, pestSpeed, pestVisible, removePest, Pest, SNEAK_STRIDE } from './pest'
import {
  makeTrap, trapTumble, removeTrap, Trap, smoothstep, lob, lobSeconds,
  THROW_LOFT, THROW_SPEED, THROW_FLIPS, TRAP_LANDS, FALL_TO, FALL_LOFT, FALL_SECONDS,
  trapGrab, trapWindup, THROW_RELEASE_AT, CARRY_PALM
} from './trap'
import type { Palm } from './trap'

// ---- What the UI shows (ui.tsx reads this) ----
export const cine = {
  playing: false,
  speaker: '', // '' = narrator
  caption: '',
  voice: null as VoiceLine | null, // the chef's voiced line for the current caption (../sfx.ts plays it when `line` moves on)
  line: 0,
  narration: null as NarratorLine | null, // Nigel's line for the current caption (../sfx.ts plays it when `narLine` moves on)
  narLine: 0,
  card: false, // the goal card (shot 5)
  canSkip: false,
  needed: 3 // hits to win, for the goal card
}

// ---- Tunables ----
const CHEF_MODEL = 'assets/Models/chef/chef_mouse.glb'
const CHEF_SCALE = 29 // same as the real chef (chef/client.ts)
const CHEF_CLIPS = ['Idle', 'Walk', 'GrabFloor', 'GrabTable', 'Throw', 'Notice', 'CarryWalk', 'Fume']
const LOOPING = ['Idle', 'Walk', 'CarryWalk', 'Fume']
const WALK_SPEED = 4 * 0.075 * CHEF_SCALE // m/s at clip speed 1, so his feet don't skate (see chef/client.ts)
const FOV = 60
const TURN_SPEED = 300 // degrees per second when he turns a corner (he turns on the spot, then walks on)
const SKIP_AFTER = 1.5 // seconds before SKIP appears
const CHEF_NAME = 'CHEF'

const v = Vector3.create

// World coordinates; the dish-pit window is at x 127, y 18-32, z 36-52.
const STAGE = {
  // Every walk follows the real chef's routes round the furniture (chef/nav.ts), so he never cuts through tables.
  tourFrom: { x: 36, z: 24 }, // shot 1: he walks the front aisle, right past the low camera...
  tourTo: { x: 84, z: 24 },
  holdSeconds: 0.3, // a moment with the bucket on his palm before the cut to the window
  hand: Vector3.create(4.1, 17.3, 6), // his flat palm in CarryWalk, from his feet (right, up, forward), for walk()'s `carried`
  // (the bucket rides his real palm through the grab and the wind-up: trapGrab / trapWindup in trap.ts)
  windowX: 127, // the camera cuts to the alley as the bucket goes through the window
  // (the lob and the fall off the bin are shared with gameplay: THROW_*, TRAP_LANDS and FALL_* in trap.ts)
  // after the fall, the human hops down off the bin and runs into the alley mouse hole ("Hole Alley" in the composite).
  // The alley floor (art/p3_alley.py, p3_nooks.py): bin x 130..142 z 36..52 (rim 5.6), bin bags at (133.2, 31.4) and
  // (130.4, 30.6), the crate stack x 134..138.2 z 25.6..29.8, pallets x 129..133 z 22.6..27.4, and the hole's own crate
  // x 128..134.6 z 13.5..21.5 with the hole in its +x face. So: hop off the bin's far corner (high enough to clear the
  // rim), run down the open side by the far wall (x 142.6), and swing round into the hole from the east.
  hopTo: Vector3.create(140, 0.2, 31.5),
  hopLoft: 3.5,
  hopSeconds: 0.7,
  runRoute: [
    Vector3.create(140, 0.2, 31.5),
    Vector3.create(140.2, 0.2, 24),
    Vector3.create(138.8, 0.2, 19.2),
    Vector3.create(136.6, 0.2, 17.6),
    Vector3.create(134.7, 0.2, 17.5) // the hole
  ],
  runSpeed: 8, // m/s to the hole (Sneak, sped up)
  inAt: 5.9 // seconds into nar_caught he's in the hole ("...a way back IN!")
}

/**
 * Caught in the act: one trap station per variant. The human tampers with something there (never shown working);
 * the chef walks up from chefFrom and stops facing `face` with the human right under his grabbing hand (grabStop).
 * chain: its ChainState id, so a fight's set can pick a station that is really on. Grab stands checked against
 * chef/nav.ts (walkable, clear walk in).
 */
type Station = {
  chain: string
  npcFrom: Vector3 // where the human sneaks from...
  npcTo: Vector3 // ...to the thing he's fiddling with (worktops are at 14.4 m)
  sneakSeconds: number
  fiddle: number // seconds he's at it, crouched, before the chef is there
  chase?: Partial<typeof CHASE> // per-station tweaks to the chase camera
  reveal?: Partial<typeof REVEAL> | Shot // per-station tweaks to the reveal camera (something overhead in the way), or a set shot
  chefFrom: Point
  face: number // the chef's yaw at the grab
  shot: Shot // the grab, wide (a close-up was tried: at every station his head, the plate rack or the stockpot
  // hid the bucket). The sneak itself is a chase camera behind the human (CHASE), so the chef is unseen till he's there.
}
const STATIONS: Station[] = [
  {
    chain: 'flood', // the dish sink: the sponge and the tap
    npcFrom: Vector3.create(117.5, 14.4, 59),
    npcTo: Vector3.create(117.5, 14.4, 51),
    sneakSeconds: 3,
    fiddle: 0.8,
    reveal: { side: -0.8, up: 1.4 }, // (the plate rack is on the other side)
    chefFrom: { x: 94.7, z: 54.9 },
    face: 90,
    shot: { from: v(113, 17.5, 40), look: v(117.5, 15.5, 53), seconds: 0, blend: 1 } // along the worktop, past the sponge; he comes in on the left
  },
  {
    // Use the pepper mill lid on the front prep table. The narrow gap above the soup pot on the range
    // made the chef clip through the stove top.
    chain: 'pepper',
    // along the worktop's front edge, the mill (68, 33) ahead; z 32 keeps him off the flour bowl (75, 36.5, r 2.75)
    npcFrom: Vector3.create(79, 14.4, 32),
    npcTo: Vector3.create(69.7, 14.4, 32),
    sneakSeconds: 3,
    fiddle: 0.8,
    chase: { side: 1.6 }, // off his right shoulder, so the chef coming up the aisle on his left stays out of frame longer
    // past the human's shoulder up at the chef, clear of the mill (straight on, it hid his face)
    reveal: { from: v(71, 17, 37.5), look: v(72.6, 21, 26), seconds: 0, blend: 0.45 },
    chefFrom: { x: 96, z: 24 }, // up the front aisle from behind the chase camera
    face: -25, // turned a little left, so he stands on the open side of the mill, not with it between them
    shot: { from: v(88, 24, 50), look: v(71, 15, 30), seconds: 0, blend: 1 } // from the back of the table: his front, the bucket over the human
  },
  {
    chain: 'walkin', // the walk-in door wedge, on the floor
    npcFrom: Vector3.create(19, 0.2, 28),
    npcTo: Vector3.create(14.6, 0.2, 21.4), // (14, 20.5) put him behind the open door's edge in the chase
    sneakSeconds: 3,
    fiddle: 0.8,
    chase: { side: 1.6 }, // off his right shoulder: the open door leaf is on his left at the wedge
    // he comes in from the side the human came from, so a camera behind the human sits at his shoulder; and from the
    // floor, looking up is all belly. A set shot instead: side-on across the room, the giant bent over the tiny human.
    reveal: { from: v(15, 26, 44), look: v(17, 12, 21.5), seconds: 0, blend: 0.45, fov: 70 },
    chefFrom: { x: 36.5, z: 22.1 },
    face: 255,
    shot: { from: v(20, 10, 34), look: v(13, 1, 20), seconds: 0, blend: 1 } // from the room side (the open door leaf hides the wedge from the left)
  }
]

/** A station in this fight's trap set if any are on (ChainState.off false), else any; random either way. */
const FORCE_STATION = '' // testing: a chain id here always plays that station
function pickStation(): Station {
  const forced = STATIONS.find((s) => s.chain === FORCE_STATION)
  if (forced) return forced
  const on = new Set<string>()
  for (const [, s] of engine.getEntitiesWith(ChainState)) if (!s.off) on.add(s.id)
  const live = STATIONS.filter((s) => on.has(s.chain))
  const from = live.length ? live : STATIONS
  return from[Math.floor(Math.random() * from.length)]
}

type Shot = {
  from: Vector3
  to?: Vector3 // the camera drifts here over the shot
  look: Vector3
  lookTo?: Vector3
  seconds: number
  blend: number // seconds to blend in from the previous shot (0 = cut)
  fov?: number // degrees (default FOV)
}

const SHOTS = {
  // from the floor as his foot stomps past (the tour passes x 47 at ~1.3 s), craning up over the whole kitchen
  kitchen: { from: v(47, 1.5, 15), to: v(64, 45, 4), look: v(49, 6, 26), lookTo: v(64, 0, 50), seconds: 7, blend: 0, fov: 85 },
  // the station shot is STATIONS[i].shot (it also frames the grab)
  windup: { from: v(98, 20, 30), look: v(116, 22, 44), seconds: 0, blend: 0 }, // the wind-up at the window, from inside
  alley: { from: v(141, 22, 66), look: v(131, 16, 44), seconds: 0, blend: 0 },
  run: { from: v(141.5, 9, 9), look: v(137, 1, 24), seconds: 0, blend: 0.6 }, // he hops down and runs for the hole, toward us
  straw: { from: v(142, 26, 46), to: v(138, 25, 45), look: v(108, 22, 44), seconds: 6.5, blend: 0 } // the chef fuming, through the window
} satisfies Record<string, Shot>

const log = (msg: string) => console.log(`[CLIENT cinematic] ${msg}`)

// ---- Timers, cancellable by SKIP ----
const timers: { t: number; done: () => void }[] = []
let now = 0 // seconds since the scene started (for timing inside the script)
let run = 0 // bumps on every start / skip; a stale run stops at its next wait
class Cancelled extends Error {}
function waitFor(seconds: number, myRun: number) {
  return new Promise<void>((resolve, reject) =>
    timers.push({ t: seconds, done: () => (myRun === run ? resolve() : reject(new Cancelled())) })
  )
}

// ---- Per-frame motion (smooth, unlike a chain of short tweens) ----
const drives = new Set<(dt: number) => void>() // all run every frame (several can overlap)
/** Calls fn(u) every frame for `seconds`, u going 0 -> 1, then once at 1. Cancelled by SKIP like any wait. */
async function over(seconds: number, wait: (s: number) => Promise<void>, fn: (u: number) => void) {
  let t = 0
  fn(0)
  const d = (dt: number) => {
    t += dt
    fn(Math.min(1, t / seconds))
  }
  drives.add(d)
  try {
    await wait(seconds)
  } finally {
    drives.delete(d)
  }
  fn(1)
}
// ---- Entities, made on start and removed at the end ----
let made: Entity[] = []
let cams: { cam: Entity; look: Entity }[] = []
let camIndex = 0
let pest: Pest | null = null // the human he catches (./pest.ts)
let trap: Trap | null = null // the bucket he traps him under (./trap.ts)

function add() {
  const e = engine.addEntity()
  made.push(e)
  return e
}

/** A smooth curve through the points (centripetal-ish Catmull-Rom), as a dense polyline. */
function curveThrough(pts: Vector3[], steps = 12): Vector3[] {
  const out: Vector3[] = [pts[0]]
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t
      const c = (a: number, b: number, d: number, e: number) =>
        0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3)
      out.push(Vector3.create(c(p0.x, p1.x, p2.x, p3.x), c(p0.y, p1.y, p2.y, p3.y), c(p0.z, p1.z, p2.z, p3.z)))
    }
  }
  return out
}

function pathLength(pts: Vector3[]) {
  const line = curveThrough(pts)
  let n = 0
  for (let i = 1; i < line.length; i++) n += Vector3.distance(line[i - 1], line[i])
  return n
}

/** Runs e along a smooth curve through pts at `speed`, facing where it's going (turns ease in over ~0.15 s). */
async function runAlong(e: Entity, pts: Vector3[], speed: number, wait: (s: number) => Promise<void>) {
  const line = curveThrough(pts)
  const at = [0]
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Vector3.distance(line[i - 1], line[i]))
  const total = at[at.length - 1]
  let yaw = yawDegrees(line[0], line[1])
  let last = 0
  Tween.deleteFrom(e)
  await over(total / speed, wait, (u) => {
    const d = u * total
    let i = 1
    while (i < line.length - 1 && at[i] < d) i++
    const f = (d - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1])
    const m = Transform.getMutable(e)
    m.position = Vector3.lerp(line[i - 1], line[i], Math.min(1, Math.max(0, f)))
    const want = yawDegrees(line[i - 1], line[i])
    const dt = Math.max(0, (u - last) * (total / speed))
    last = u
    yaw += angleDiff(yaw, want) * Math.min(1, dt / 0.15)
    m.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
  })
}

function moveTween(e: Entity, from: Vector3, to: Vector3, seconds: number, easing = EasingFunction.EF_LINEAR) {
  Transform.getMutable(e).position = from
  Tween.createOrReplace(e, {
    mode: Tween.Mode.Move({ start: from, end: to }),
    duration: Math.max(1, seconds * 1000),
    easingFunction: easing,
    currentTime: 0
  })
}

function shot(s: Shot) {
  camIndex = (camIndex + 1) % 2 // alternate between two cameras so every switch is a real change
  const { cam, look } = cams[camIndex]
  Tween.deleteFrom(cam)
  Tween.deleteFrom(look)
  Transform.getMutable(cam).position = s.from
  // aimed by hand too: a camera's first shot was seen to ignore lookAtEntity and face +z
  Transform.getMutable(cam).rotation = Quaternion.lookRotation(Vector3.subtract(s.look, s.from))
  Transform.getMutable(look).position = s.look
  if (s.to && s.seconds > 0) moveTween(cam, s.from, s.to, s.seconds, EasingFunction.EF_EASESINE)
  if (s.lookTo && s.seconds > 0) moveTween(look, s.look, s.lookTo, s.seconds, EasingFunction.EF_EASESINE)
  VirtualCamera.createOrReplace(cam, {
    lookAtEntity: look,
    fov: s.fov ?? FOV,
    defaultTransition: { transitionMode: VirtualCamera.Transition.Time(s.blend) }
  })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam })
}

/**
 * The player's own view: a third-person camera behind the human's shoulder (offsets from his feet, along his facing).
 * Used for the sneak, so the opening plays the way the game feels.
 */
// side: to his right (negative: left), follow: how fast it catches up (1/s)
const CHASE = { back: 3.2, up: 2.6, side: 0, ahead: 3, lookUp: 1.1, follow: 5 } as {
  back: number; up: number; side: number; ahead: number; lookUp: number; follow: number
}
function chaseFrame(at: Vector3, yaw: number, tweak: Partial<typeof CHASE> = {}) {
  const c = { ...CHASE, ...tweak }
  const fwd = Vector3.rotate(Vector3.Forward(), Quaternion.fromEulerDegrees(0, yaw, 0))
  const right = { x: fwd.z, z: -fwd.x }
  return {
    from: Vector3.add(at, v(-fwd.x * c.back + right.x * c.side, c.up, -fwd.z * c.back + right.z * c.side)),
    look: Vector3.add(at, v(fwd.x * c.ahead, c.lookUp, fwd.z * c.ahead))
  }
}
/** Starts the current camera trailing e (call right after shot(chaseFrame...)); returns a function that stops it. */
function follow(e: Entity, tweak: Partial<typeof CHASE> = {}) {
  const follow = tweak.follow ?? CHASE.follow
  const { cam, look } = cams[camIndex]
  let camAt = Vector3.clone(Transform.get(cam).position)
  const d = (dt: number) => {
    const t = Transform.get(e)
    const yaw = Quaternion.toEulerAngles(t.rotation).y
    const want = chaseFrame(t.position, yaw, tweak)
    camAt = Vector3.lerp(camAt, want.from, Math.min(1, dt * follow))
    Transform.getMutable(cam).position = camAt
    Transform.getMutable(look).position = want.look
  }
  drives.add(d)
  return () => {
    drives.delete(d)
  }
}
/**
 * The reveal: low behind the human, looking up past him at the chef's face. The camera sits back along the way he
 * just sneaked in (open at every station: he walked it) and a little off to the side away from the chef.
 */
const REVEAL = { back: 3.4, up: 0.9, side: 1.4, face: 21.5 } as { back: number; up: number; side: number; face: number } // face: the chef's face height above the floor he stands on
function revealShot(from: Vector3, npc: Vector3, chef: Point, tweak: Partial<typeof REVEAL> = {}): Shot {
  const r = { ...REVEAL, ...tweak }
  const unit = (x: number, z: number) => {
    const n = Math.max(0.01, Math.hypot(x, z))
    return { x: x / n, z: z / n }
  }
  const back = unit(from.x - npc.x, from.z - npc.z)
  const away = unit(npc.x - chef.x, npc.z - chef.z)
  return {
    from: v(npc.x + back.x * r.back + away.x * r.side, npc.y + r.up, npc.z + back.z * r.back + away.z * r.side),
    look: v(chef.x, r.face, chef.z),
    seconds: 0,
    blend: 0.45
  }
}

// The chef's lines are voiced (./chef/voice-lines.ts): the caption shows the voiced wording, ../sfx.ts plays the clip
// when cine.line moves on, and say() returns the clip's length so the script can let a line finish (voiceLeft).
let voiceEnd = 0
function say(speaker: string, caption: string): number {
  const voiced = speaker === CHEF_NAME ? INTRO_VOICE[caption] : undefined
  cine.speaker = speaker
  cine.caption = voiced ? voiced.text : caption
  if (!voiced) return 0
  cine.voice = voiced
  cine.line++
  voiceEnd = now + voiced.seconds
  return voiced.seconds
}
const voiceLeft = () => Math.max(0, voiceEnd - now)

/** Nigel says a line (by its id in ../narrator-lines.ts); returns its length (0 if it has no clip yet). */
let narrationEnd = 0
function narrate(id: string, fallback = ''): number {
  const line = NARRATOR[id]
  cine.speaker = ''
  cine.caption = line ? line.text : fallback
  if (!line) return 0
  cine.narration = line
  cine.narLine++
  narrationEnd = now + line.seconds
  return line.seconds
}
const narrationLeft = () => Math.max(0, narrationEnd - now)

// ---- The stand-in chef ----
type Actor = { body: Entity; model: Entity; hand: Entity }
let clipNow = ''
let talker: Entity | null = null // the stand-in chef's model, for lip sync
function makeChef(): Actor {
  const body = add()
  Transform.create(body, { position: v(STAGE.tourFrom.x, 0, STAGE.tourFrom.z) })
  const model = add()
  Transform.create(model, { parent: body, scale: v(CHEF_SCALE, CHEF_SCALE, CHEF_SCALE) })
  GltfContainer.create(model, { src: CHEF_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  Animator.create(model, {
    states: [
      ...CHEF_CLIPS.map((clip) => ({ clip, playing: clip === 'Idle', loop: LOOPING.includes(clip), speed: 1, shouldReset: !LOOPING.includes(clip) })),
      ...talkStates(CHEF_CLIPS, LOOPING, 'Idle') // lip sync (./chef/mouth.ts), driven every frame by setupCinematic's system
    ]
  })
  clipNow = 'Idle'
  talker = model
  const hand = add()
  Transform.create(hand, { parent: body, position: STAGE.hand })
  return { body, model, hand }
}

function play(chef: Actor, clip: string) {
  if (clip === clipNow) return
  clipNow = clip
  playBody(chef.model, clip, !LOOPING.includes(clip)) // keeps his mouth states playing
}

function face(chef: Actor, yaw: number) {
  Transform.getMutable(chef.body).rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
}

/** His hand's world position if he stood at `at` facing `yaw`. */
function handAt(at: Point, yaw: number, local = STAGE.hand) {
  return Vector3.add(v(at.x, 0, at.z), Vector3.rotate(local, Quaternion.fromEulerDegrees(0, yaw, 0)))
}

/**
 * Walks him along the real chef's route round the furniture, one straight leg at a time.
 * carried: what's on his palm (the bucket, ./trap.ts), tweened from hand to hand on each leg, in step with him.
 */
async function walk(chef: Actor, from: Point, to: Point, wait: (s: number) => Promise<void>, clip = 'Walk', carried?: Entity) {
  let at = from
  let facing = Quaternion.toEulerAngles(Transform.get(chef.body).rotation).y
  play(chef, clip)
  for (const p of findPath(from, to)) {
    const seconds = Math.hypot(p.x - at.x, p.z - at.z) / WALK_SPEED
    if (seconds < 0.02) continue
    const yaw = yawDegrees(at, p)
    // a corner: turn round smoothly first (and whatever's on his palm swings round with him)
    const turn = angleDiff(facing, yaw)
    if (Math.abs(turn) > 8) {
      const start = facing
      const here = at
      if (carried) Tween.deleteFrom(carried)
      await over(Math.abs(turn) / TURN_SPEED, wait, (u) => {
        const y = start + turn * smoothstep(u)
        face(chef, y)
        if (carried) {
          Transform.getMutable(carried).position = handAt(here, y)
          Transform.getMutable(carried).rotation = Quaternion.fromEulerDegrees(0, y, 0)
        }
      })
    }
    facing = yaw
    face(chef, yaw)
    moveTween(chef.body, v(at.x, 0, at.z), v(p.x, 0, p.z), seconds)
    if (carried) {
      Transform.getMutable(carried).rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
      moveTween(carried, handAt(at, yaw), handAt(p, yaw), seconds)
    }
    await wait(seconds)
    at = p
  }
  Tween.deleteFrom(chef.body)
  Transform.getMutable(chef.body).position = v(at.x, 0, at.z)
  return at
}

/** Where he stands to grab, facing `yaw`: the human ends up right under his reaching right hand (as brain.ts does). */
function grabStop(npc: Vector3, yaw: number) {
  const g = grabFor(npc.y)
  const f = { x: Math.sin((yaw * Math.PI) / 180), z: Math.cos((yaw * Math.PI) / 180) }
  const right = { x: f.z, z: -f.x }
  return {
    stop: { x: npc.x - f.x * g.forward - right.x * g.side, z: npc.z - f.z * g.forward - right.z * g.side },
    clip: g.clip
  }
}

/** Turns a point held by him (trap.ts Palm) into a world position, for where he stands and faces right now. */
function palmOf(chef: Actor) {
  return (p: Palm) => {
    const t = Transform.get(chef.body)
    return Vector3.add(t.position, Vector3.rotate(v(p.side, p.height, p.forward), t.rotation))
  }
}

function playersHere() {
  let n = 0
  for (const _ of engine.getEntitiesWith(PlayerIdentityData)) n++
  return n
}

// ---- The script ----
async function script(myRun: number, toStart: () => Promise<void>) {
  const wait = (s: number) => waitFor(s, myRun)
  const chef = makeChef()
  const st = pickStation()
  log(`station: ${st.chain}`)

  // 1. The kitchen: from the floor as he stomps past, craning up over the whole room
  shot(SHOTS.kitchen)
  const shotStart = now
  const touring = walk(chef, STAGE.tourFrom, STAGE.tourTo, wait)
    .then(() => play(chef, 'Idle'))
    .catch(() => {}) // cancelled by SKIP
  await wait(0.6)
  say(CHEF_NAME, 'Nobody touches my SOUP!')
  await wait(SKIP_AFTER - 0.6)
  cine.canSkip = true
  await wait(voiceLeft() + 0.15)
  await wait(narrate('nar_rule_one', 'Listen carefully... He runs this kitchen... Rule one: never let him see you.'))
  await wait(Math.max(0.2, SHOTS.kitchen.seconds - (now - shotStart)))

  // 2. Caught in the act, the way the game feels: behind a human sneaking up to a trap station (what it does is never
  // shown). The chef walks in unseen; he's only in the picture once he's standing over him.
  const yaw0 = yawDegrees(st.npcFrom, st.npcTo)
  const caught = makePest(st.npcFrom, yaw0, 'Sneak')
  pest = caught
  const npc = caught.root
  await touring // long done by now; keeps the tour from moving him after this
  const { stop, clip: grabClip } = grabStop(st.npcTo, st.face)
  Transform.getMutable(chef.body).position = v(st.chefFrom.x, 0, st.chefFrom.z)
  face(chef, yawDegrees(st.chefFrom, stop))
  play(chef, 'Idle')
  shot({ ...chaseFrame(st.npcFrom, yaw0, st.chase), seconds: 0, blend: 0 })
  const unfollow = follow(npc, st.chase)
  const sneakSpeed = Vector3.distance(st.npcFrom, st.npcTo) / st.sneakSeconds
  pestSpeed(caught, sneakSpeed / SNEAK_STRIDE)
  narrate('nar_trouble', "We've been causing him a little trouble lately.")
  // the chef sets off so he's there `fiddle` seconds after the human (off camera: the chase looks the other way)
  const walkSeconds = Math.hypot(stop.x - st.chefFrom.x, stop.z - st.chefFrom.z) / WALK_SPEED
  const chefWalk = wait(Math.max(0, st.sneakSeconds + st.fiddle - walkSeconds)).then(() => walk(chef, st.chefFrom, stop, wait))
  chefWalk.catch(() => {}) // (SKIP)
  await runAlong(npc, [st.npcFrom, st.npcTo], sneakSpeed, wait)
  pestSpeed(caught, 0) // there: crouched over it, busy
  const at = await chefWalk
  await wait(narrationLeft())
  unfollow()
  // he notices; the human whirls round, and we see the chef from down there
  const turnFrom = Quaternion.toEulerAngles(Transform.get(chef.body).rotation).y
  const turn = angleDiff(turnFrom, st.face)
  play(chef, 'Notice')
  Transform.getMutable(npc).rotation = Quaternion.fromEulerDegrees(0, yawDegrees(st.npcTo, at), 0)
  pestSpeed(caught, 1)
  pestClip(caught, 'Scared')
  shot(st.reveal && 'look' in st.reveal ? st.reveal : revealShot(st.npcFrom, st.npcTo, at, st.reveal))
  const heard = say(CHEF_NAME, "Hm? What's that...?")
  await over(Math.max(0.15, Math.abs(turn) / TURN_SPEED), wait, (u) => face(chef, turnFrom + turn * smoothstep(u)))
  await wait(Math.max(0.2, Math.max(1.2, heard) - Math.abs(turn) / TURN_SPEED))

  // cut wide for the grab
  shot({ ...st.shot, blend: 0 })
  // the grab: the bucket comes down under his hand over the human, then is flicked up onto his palm (as in gameplay)
  play(chef, grabClip)
  say(CHEF_NAME, 'GOTCHA!')
  const grabYaw = st.face
  const palm = palmOf(chef)
  const bucket = makeTrap(palm(CARRY_PALM), grabYaw)
  trap = bucket
  const held = bucket.root
  Transform.getMutable(held).scale = v(0.01, 0.01, 0.01)
  await over(GRAB.lifted, wait, (u) => {
    trapGrab(bucket, grabClip, u * GRAB.lifted, st.npcTo, grabYaw, palm)
    if (u * GRAB.lifted >= GRAB.press) pestVisible(caught, false) // under it now
  })
  await wait(Math.max(STAGE.holdSeconds, voiceLeft())) // let "GOTCHA!" finish

  // 3. Cut on the action: at the window, winding up (no carry walk)
  Transform.getMutable(chef.body).position = v(TOSS_SPOT.x, 0, TOSS_SPOT.z)
  face(chef, TOSS_SPOT.yaw)
  shot(SHOTS.windup)
  play(chef, 'Throw')
  say(CHEF_NAME, 'And STAY OUT!')
  await over(THROW_RELEASE_AT, wait, (u) => trapWindup(bucket, u * THROW_RELEASE_AT, TOSS_SPOT.yaw, palm))

  // the throw: a lob out through the window on the inside camera, then the landing from the alley
  const releasedAt = Vector3.clone(Transform.get(held).position)
  let cut = false
  await over(lobSeconds(releasedAt, TRAP_LANDS, THROW_SPEED), wait, (u) => {
    const p = lob(releasedAt, TRAP_LANDS, THROW_LOFT, u)
    Transform.getMutable(held).position = p
    trapTumble(bucket, 360 * THROW_FLIPS * u)
    if (!cut && p.x >= STAGE.windowX) {
      cut = true
      shot(SHOTS.alley)
    }
  })
  play(chef, 'Fume') // (seen again in the last-straw shot)
  // it hits the bin and falls straight off: there he is, flat on his back on the lid
  Tween.deleteFrom(npc)
  Transform.getMutable(npc).position = TRAP_LANDS
  Transform.getMutable(npc).rotation = Quaternion.fromEulerDegrees(0, -90, 0) // feet to the window
  Transform.getMutable(held).rotation = Quaternion.fromEulerDegrees(0, yawDegrees(TRAP_LANDS, FALL_TO), 0)
  over(FALL_SECONDS, wait, (u) => {
    Transform.getMutable(held).position = lob(TRAP_LANDS, FALL_TO, FALL_LOFT, u)
    trapTumble(bucket, 180 * smoothstep(u))
  }).catch(() => {}) // (runs alongside; SKIP stops it)
  await wait(0.1) // it's clear of him
  pestVisible(caught, true)
  pestClip(caught, 'Land')
  const caughtSeconds = narrate('nar_caught', "Get caught and you'll be tossed out of the kitchen... Keep in mind, there's always a way back in!")
  const caughtAt = now
  // timed to the line (nar_caught take 12: "...kitchen" ends 3.3 s, "Keep in mind," 3.4-4.1, "...way back in!" to 6.1):
  // dazed on the lid, up and cowering at the window, then off the bin and into the hole on "...back in"
  const runSeconds = pathLength(STAGE.runRoute) / STAGE.runSpeed
  const inAt = caughtSeconds > 0 ? Math.min(caughtSeconds, STAGE.inAt) : 3.7
  const hopAt = Math.max(1.2, inAt - runSeconds - STAGE.hopSeconds)
  await wait(Math.max(0.6, hopAt - 1.3))
  pestClip(caught, 'Scared')
  Transform.getMutable(npc).position = v(TRAP_LANDS.x, TRAP_LANDS.y, TRAP_LANDS.z)
  Transform.getMutable(npc).rotation = Quaternion.fromEulerDegrees(0, -90, 0) // up at the window
  await wait(Math.max(0.1, hopAt - (now - caughtAt)))
  // he hops down off the bin...
  pestClip(caught, 'Tumble')
  Transform.getMutable(npc).rotation = Quaternion.fromEulerDegrees(0, yawDegrees(TRAP_LANDS, STAGE.hopTo), 0)
  await over(STAGE.hopSeconds, wait, (u) => {
    Transform.getMutable(npc).position = lob(TRAP_LANDS, STAGE.hopTo, STAGE.hopLoft, u)
  })
  // ...and scurries round the crates into the mouse hole
  pestClip(caught, 'Sneak')
  shot(SHOTS.run)
  pestSpeed(caught, STAGE.runSpeed / SNEAK_STRIDE)
  await runAlong(npc, STAGE.runRoute, STAGE.runSpeed, wait)
  pestVisible(caught, false)
  await wait(0.35)

  // 4. The last straw: the chef fuming at the window, seen from the alley (cut to while "tossed out" finishes)
  shot(SHOTS.straw)
  await wait(narrationLeft() + 0.15)
  await wait(narrate('nar_last_straw', "But he's on his last straw. A few more disasters and he'll quit...") + 0.3)

  // 5. Back to the player, at their mouse hole, with the goal card. It stays up until the player closes it (owner,
  // 2026-11-24: it went by too fast to read): GOT IT on the card, or E (closeGoalCard). SKIP goes while it shows.
  await finish(toStart)
  cine.card = true
  cine.canSkip = false
  await wait(narrate('nar_ours', '...then the kitchen is OURS!') + 0.4)
  cine.caption = ''
  for (;;) await wait(1) // until closeGoalCard() cancels this run
}

/** Shared ending of a played or skipped cinematic: release the camera at the player's start hole. */
async function finish(toStart: () => Promise<void>) {
  try {
    await toStart()
  } catch (e) {
    log(`move to start failed: ${e}`)
  }
  drives.clear() // a chase camera still trailing (SKIP mid-sneak)
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
  for (const e of made) engine.removeEntity(e)
  if (pest) removePest(pest)
  pest = null
  if (trap) removeTrap(trap)
  trap = null
  made = []
  const oldCams = cams
  cams = []
  // let the view blend back before the cameras go
  timers.push({ t: 1, done: () => oldCams.forEach(({ cam, look }) => (engine.removeEntity(cam), engine.removeEntity(look))) })
}

let onDone: (skipped: boolean) => void = () => {}
let startFn: () => Promise<void> = async () => {}

/** Plays the cinematic. onDone(skipped) runs once the player is at their hole and should get control. */
export function playCinematic(toStart: () => Promise<void>, done: (skipped: boolean) => void) {
  run += 1
  const myRun = run
  onDone = done
  startFn = toStart
  cams = [0, 1].map(() => {
    const cam = engine.addEntity()
    const look = engine.addEntity()
    Transform.create(cam, {})
    Transform.create(look, {})
    return { cam, look }
  })
  let st = null
  for (const [, s] of engine.getEntitiesWith(ChefState)) st = s
  cine.needed = st && st.phase === 'fight' ? st.needed : hitsToWin(Math.max(1, playersHere()))
  cine.playing = true
  cine.card = false
  cine.canSkip = false
  log('start')
  script(myRun, toStart)
    .then(() => {
      if (myRun !== run) return
      end(false)
    })
    .catch((e) => {
      if (e instanceof Cancelled) return
      log(`failed: ${e}`)
      if (myRun === run) skipCinematic()
    })
}

function end(skipped: boolean) {
  cine.playing = false
  cine.card = false
  cine.canSkip = false
  say('', '')
  log(skipped ? 'skipped' : 'done')
  onDone(skipped)
}

/** SKIP: stop the script, put the player at their hole, hand over. */
export function skipCinematic() {
  if (!cine.playing) return
  run += 1 // the running script stops at its next wait
  const wasAtCard = cine.card
  cine.canSkip = false
  if (wasAtCard) return end(true) // already at the hole
  finish(startFn).then(() => end(true))
}

/** The goal card's GOT IT (ui.tsx), or E while it shows: the intro is over, played to the end (not skipped). */
export function closeGoalCard() {
  if (!cine.playing || !cine.card) return
  run += 1 // the script is waiting on the card: this stops it
  end(false)
}

export function setupCinematic() {
  engine.addSystem((dt) => {
    now += dt
    if (cine.card && cine.playing && inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) closeGoalCard()
    if (talker) showMouth(talker)
    for (const d of Array.from(drives)) d(dt)
    for (let i = timers.length - 1; i >= 0; i--) {
      timers[i].t -= dt
      if (timers[i].t <= 0) {
        const done = timers[i].done
        timers.splice(i, 1)
        done()
      }
    }
  })
}
