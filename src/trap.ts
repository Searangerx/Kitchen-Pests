// The trap: an upturned bucket the chef slams over a caught human, like a bug under a glass. He carries
// it on his palm and lobs it out of the dish-pit window; it hits the alley bin rim-down and falls straight off it,
// revealing them. It's opaque, so whoever is underneath never has to be carried: the caught player stays put, hidden,
// and is moved onto the bin while it's in the air. Used by the intro (./cinematic.ts) and in gameplay (./chef/client.ts).
import { engine, Entity, Transform, GltfContainer } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { GRAB } from './chef/brain'
import { PALM_FPS, PALM_TRACK, PALM_CARRY } from './chef/palm-track'

const MODEL = 'assets/Models/kitchen/bucket.gltf' // 4 m across, 3.2 m tall, origin at the bottom
// 20% bigger than the kitchen's bucket (4.8 m across, 3.84 m tall), so its top meets his palm in GrabFloor's squat
// (~4.3 m) and in GrabTable on a 14.4 m worktop (~17.7 m).
const SCALE = 1.2
export const TRAP_HEIGHT = 3.2 * SCALE

// ---- The throw and the fall off the bin (shared by gameplay and the intro) ----
// The throw is a real lob: a parabola from where he lets go to the bin lid, at a steady sideways speed, flipping end
// over end exactly once so it comes down rim-first. Shoved off his palm ~19 m up, 7 m in front of TOSS_SPOT (
// it used to leave from 27 m over his shoulder, where his hand never was), a loft of 10 passes the window opening
// (x 127, y 18-32) at about y 21-25 and comes down on the garbage in the bin.
export const THROW_LOFT = 10 // metres the arc bulges above a straight line from release to landing (8 when it landed at 12.15)
export const THROW_SPEED = 32 // metres per second across the ground (about 1 s of flight)
export const THROW_FLIPS = 1 // whole end-over-end turns in the air
// Rim-down on the garbage in the open bin (the mound is ~6.9 m at the bin's middle, the rim 5.6 m; it was
// 12.15, the top of the open lid behind the bin, with the bin's collider raised to match). ./chef/client.ts BIN_FEET.
export const TRAP_LANDS = Vector3.create(136, 7.0, 44)
// It hits the garbage and tips off over the bin's front rim (z 36, 5.6 m) into the alley, turning over once more to
// land mouth-up (from 7 m a fall toward +z went through the bin's back wall and its open lid).
export const FALL_TO = Vector3.create(136.5, 0.1, 30)
export const FALL_LOFT = 4 // clears the front rim by ~1.5 m
export const FALL_SECONDS = 0.85

/** root sits at the centre of the (downward) rim: put it on the floor to cover someone, or on his palm to carry. */
export type Trap = { root: Entity; spin: Entity; model: Entity }

export function makeTrap(position: Vector3, yaw = 0): Trap {
  const root = engine.addEntity()
  Transform.create(root, { position, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  // turns over round its middle
  const spin = engine.addEntity()
  Transform.create(spin, { parent: root, position: Vector3.create(0, TRAP_HEIGHT / 2, 0) })
  // upside down: the bottom on top, the rim at the root
  const model = engine.addEntity()
  Transform.create(model, {
    parent: spin,
    position: Vector3.create(0, TRAP_HEIGHT / 2, 0),
    rotation: Quaternion.fromEulerDegrees(180, 0, 0),
    scale: Vector3.create(SCALE, SCALE, SCALE)
  })
  GltfContainer.create(model, { src: MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  return { root, spin, model }
}

/** Turned end over end by `degrees` (round its middle, about the root's sideways axis; 0 = rim down). */
export function trapTumble(t: Trap, degrees: number) {
  Transform.getMutable(t.spin).rotation = Quaternion.fromEulerDegrees(degrees, 0, 0)
}

/** A point on a lob from a to b, s from 0 to 1 (s is time: steady across the ground, gravity up and down). */
export function lob(a: Vector3, b: Vector3, loft: number, s: number) {
  const p = Vector3.lerp(a, b, s)
  return Vector3.create(p.x, p.y + 4 * loft * s * (1 - s), p.z)
}

/** Seconds a lob from a to b takes at `speed` across the ground. */
export function lobSeconds(a: Vector3, b: Vector3, speed: number) {
  return Math.max(0.3, Math.hypot(b.x - a.x, b.z - a.z) / speed)
}

/** A point on the curve from a to c that bends toward b (quadratic Bezier), u from 0 to 1. */
export function bezier(a: Vector3, b: Vector3, c: Vector3, u: number) {
  const ab = Vector3.lerp(a, b, u)
  const bc = Vector3.lerp(b, c, u)
  return Vector3.lerp(ab, bc, u)
}

/** The swoop it takes coming down over someone (or back up): from, over the spot at from's height, down to it. */
export function swoop(from: Vector3, spot: Vector3, u: number) {
  return bezier(from, Vector3.create(spot.x, from.y, spot.z), spot, u)
}

export const smoothstep = (u: number) => u * u * (3 - 2 * u)
export const easeIn = (u: number) => u * u * u // accelerates into the slam

/** A little squash when it slams down: 1 at rest, flattened at t = 0, springing back over `seconds`. */
export function thump(t: Trap, since: number, seconds = 0.18) {
  const u = Math.min(1, Math.max(0, since / seconds))
  const squash = 0.14 * (1 - u) * Math.cos(u * Math.PI * 1.5)
  Transform.getMutable(t.root).scale = Vector3.create(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6)
}

export function removeTrap(t: Trap) {
  engine.removeEntity(t.model)
  engine.removeEntity(t.spin)
  engine.removeEntity(t.root)
}

// ---- In his hand ----
// The bucket rides the chef's real right palm through his grab, carry and throw clips: art/chef/export_mouse_chef.py
// writes where the palm is on every frame (./chef/palm-track.ts), and these put the bucket there. Before, it followed
// curves of its own and was up to 8 m from his hand. Used by gameplay (./chef/client.ts) and the intro (./cinematic.ts).
/** A point held by him, in metres from his feet: side (to his right), forward, height. */
export type Palm = { side: number; forward: number; height: number }
/** Turns a Palm into a world position for the chef as he's drawn now. */
export type PalmToWorld = (p: Palm) => Vector3

/** Where the middle of his right palm is `t` seconds into a capture clip (GrabFloor, GrabTable, Throw); held at its end. */
export function palmIn(clip: string, t: number): Palm {
  const track = PALM_TRACK[clip]
  if (!track) return CARRY_PALM
  const last = track.length / 3 - 1
  const f = Math.min(last, Math.max(0, t * PALM_FPS))
  const i = Math.min(last - 1, Math.floor(f))
  const u = f - i
  const at = (k: number) => track[i * 3 + k] + (track[(i + 1) * 3 + k] - track[i * 3 + k]) * u
  return { side: at(0), forward: at(1), height: at(2) }
}
/** His flat palm in CarryWalk (keyed still while he walks). */
export const CARRY_PALM: Palm = { side: PALM_CARRY[0], forward: PALM_CARRY[1], height: PALM_CARRY[2] }
/** Seconds into Throw when it leaves his hand (frame 15). */
export const THROW_RELEASE_AT = 14 / 24

const PALM_SKIN = 0.2 // metres between the palm's bone and the bucket: his hand is that thick
const BUCKET_GROW = 0.2 // seconds for the bucket to grow in under his hand
const SLAM_TILT = 30 // degrees it's tipped toward them as it comes down, levelling out as it lands
const SLAM_AIM = 0.55 // from this far through the slam it leaves his hand's line for the caught player's spot
const RATTLE = { at: [15 / 24, 25 / 24], seconds: 0.25, degrees: 4 } // they bang about inside as he shoves down (frames 16, 26)
const FLICK = { hop: 1.2, tilt: 14 } // flicked up onto his palm: metres it hops over a straight line, degrees it tips
const CARRY_RATTLE = { every: 1.3, seconds: 0.35, degrees: 3, hop: 0.25 } // on his palm: whoever's inside keeps kicking

const yawOnly = (yaw: number) => Quaternion.fromEulerDegrees(0, yaw, 0)
const onPalm = (p: Vector3) => Vector3.create(p.x, p.y + PALM_SKIN, p.z)

/**
 * The grab, `t` seconds into GrabFloor / GrabTable: under his hand as it comes down, slammed over `spot` (wherever
 * the caught player really is: his hand only comes down near it), held there while he shoves and they rattle about,
 * flicked up onto his palm as it comes round under it, then riding the palm up into the carry.
 */
export function trapGrab(t: Trap, clip: string, time: number, spot: Vector3, yaw: number, world: PalmToWorld) {
  const root = Transform.getMutable(t.root)
  const palm = world(palmIn(clip, time))
  root.scale = Vector3.One()
  root.rotation = yawOnly(yaw)
  if (time < GRAB.press) {
    const u = time / GRAB.press
    const g = Math.max(0.01, Math.min(1, time / BUCKET_GROW)) // grows in under his hand (its bottom stays on his palm)
    const hanging = Vector3.create(palm.x, palm.y - PALM_SKIN - TRAP_HEIGHT * g, palm.z)
    root.position = Vector3.lerp(hanging, spot, smoothstep(Math.max(0, (u - SLAM_AIM) / (1 - SLAM_AIM))))
    root.scale = Vector3.create(g, g, g)
    root.rotation = Quaternion.fromEulerDegrees(SLAM_TILT * (1 - smoothstep(u)), yaw, 0)
  } else if (time < GRAB.release) {
    thump(t, time - GRAB.press)
    root.position = Vector3.clone(spot)
    let rattle = 0
    for (const at of RATTLE.at) {
      const u = (time - at) / RATTLE.seconds
      if (u > 0 && u < 1) rattle += RATTLE.degrees * Math.sin(u * Math.PI * 6) * (1 - u)
    }
    root.rotation = Quaternion.fromEulerDegrees(rattle, yaw, rattle * 0.6)
  } else if (time < GRAB.caught) {
    const u = (time - GRAB.release) / (GRAB.caught - GRAB.release)
    const p = Vector3.lerp(spot, onPalm(palm), smoothstep(u))
    root.position = Vector3.create(p.x, p.y + 4 * FLICK.hop * u * (1 - u), p.z)
    root.rotation = Quaternion.fromEulerDegrees(0, yaw, FLICK.tilt * Math.sin(u * Math.PI)) // its far edge lifts first
  } else root.position = onPalm(palm)
}

/** Carried on his flat palm (CarryWalk); every so often whoever's inside gives it a kick. `time`: seconds carried. */
export function trapCarried(t: Trap, time: number, yaw: number, world: PalmToWorld) {
  const root = Transform.getMutable(t.root)
  const u = (time % CARRY_RATTLE.every) / CARRY_RATTLE.seconds
  const kick = u < 1 ? Math.sin(u * Math.PI * 4) * (1 - u) : 0
  const p = onPalm(world(CARRY_PALM))
  root.position = Vector3.create(p.x, p.y + CARRY_RATTLE.hop * Math.abs(kick), p.z)
  root.rotation = Quaternion.fromEulerDegrees(CARRY_RATTLE.degrees * kick, yaw, CARRY_RATTLE.degrees * 0.6 * kick)
  root.scale = Vector3.One()
}

/** The wind-up, `time` seconds into Throw (up to THROW_RELEASE_AT): still on his palm as it swings back and shoves. */
export function trapWindup(t: Trap, time: number, yaw: number, world: PalmToWorld) {
  const root = Transform.getMutable(t.root)
  root.position = onPalm(world(palmIn('Throw', Math.min(time, THROW_RELEASE_AT))))
  root.rotation = yawOnly(yaw)
  root.scale = Vector3.One()
}
