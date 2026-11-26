// Towel climbs, ladder style (owner: "make towels climb more like a ladder / netting like in other games").
// Client only. Replaces the old automatic 2 s ride (index.ts). Each towel is a Creator Hub piece ("Towel Oven", ...)
// whose Transform IS the climbable strip (centre, scale = size; thin along `into`); it is read every frame, so the
// towels keep working when moved in the editor.
//
// How it plays:
//   - walk into the towel's face holding forward (W) and you grab on (from below the pull-over line only)
//   - W climbs, nothing held hangs (a slow slide down), S climbs down faster
//   - jump lets go with a small push off the towel
//   - reach the top holding W and you pull yourself over onto the surface (a short scripted mantle)
//   - a catch (the bucket: ./updraft.ts liftHeld) or any other freeze (intro, burrow, ending: ./freeze.ts) drops your
//     grip at once, and aborts a pull-over
// Movement is a continuous upward force (player-physics), steered every frame towards a target climb speed (a PI
// controller), so the numbers don't depend on knowing the Explorer's exact gravity: the controller's integral learns
// the force that holds you still and keeps it for the next climb. It only learns in steady climbing (not just after a
// grab, not on a teleport frame, not in steam, not while something blocks you), so one odd frame can't spoil it.
// A small force also presses you into the towel. All numbers are first guesses, unseen in-world.
// Review fixes (subagent review, bugs 1-7): shared freeze owner, gating, missing towel, grab-from-the-top,
// velocity spikes, integral windup, mantle keeps your sideways place.
//
// towelClimb() says what the local player is doing on a towel right now (./towel-emote.ts plays the clips from it).
import { engine, Entity, Transform, Physics, inputSystem, InputAction, PointerEventType, MeshCollider, ColliderLayer } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { liftHeld, inUpdraft } from './updraft'
import { freeze, unfreeze, frozenBy } from './freeze'

// "into" points from the towel onto the surface you climb up to. footSide says which side of the towel you usually climb on
// (-1 = in front of it, from the floor; +1 = behind it, from a shelf); players can grab either face.
// wall: true gives the towel an invisible solid box (its own Transform's size) for towels with nothing solid behind
// them, so pushing W into the face holds you against it instead of walking you through it.
const TOWELS: { name: string; into: Vector3; footSide: number; wall?: boolean }[] = [
  // Owner: "the only towel that doesn't let me clip through it is the pantry dish towel" -> walls on all four.
  // (Towel Oven's box was moved from z 81.85 onto its model's hanging sheet at 81.50, so the wall is the cloth you see.)
  { name: 'Towel Oven', into: Vector3.create(0, 0, 1), footSide: -1, wall: true }, // floor -> cooking line
  // Owner: "I walked through the rack towel making it impossible to climb"
  // You climb its inside face; the towel sits at x 12.6 (moved out 0.8 m) so you climb in the gap in front of
  // Rack Shelf 3 (x 2.0-11.6, top 21.6) instead of under it. You grab it from the shelf 2 edge (within GRAB.outMax).
  { name: 'Towel Rack', into: Vector3.create(-1, 0, 0), footSide: 1, wall: true }, // rack shelf 2 -> top shelf
  { name: 'Towel Table', into: Vector3.create(0, 0, 1), footSide: -1, wall: true }, // floor -> prep table 2
  { name: 'Towel Apron', into: Vector3.create(0, 0, -1), footSide: -1, wall: true }, // floor -> jacket pocket by the dining doors
  // Roof easter egg: the survivor's knotted tea towels down the kitchen's alley wall over the back-door lamp,
  // from the last box of the alley climb (40.4 m, art/p4_roof.py CLIMB) up to the parapet; the pull-over lands on the roof.
  { name: 'Towel Roof Rope', into: Vector3.create(-1, 0, 0), footSide: -1, wall: true }
]

// m/s targets: W, nothing held, S (owner: "increase the climb speed, it's too slow to be useful": up 3 -> 7)
const SPEED = { up: 7, hang: -0.4, down: -7 }
// A/D move you along the towel (walking is frozen while you grip: see below), steered to this sideways speed
const SIDEWAYS = { speed: 2.5, gain: 12, max: 30 }
const GROUNDED = { still: 0.05, seconds: 0.3 } // gripping at the foot, not climbing, not moving for this long: let go
// force = hold + gain * (target - vy); hold is learned. Bounds: the steam lifts you at 35, so gravity is under that.
const CONTROL = { gain: 10, learn: 4, start: 20, min: 8, max: 40, cap: 70 }
const LEARN = { after: 0.3, maxErr: 1.5 } // learn only this long after a grab, and only while within this of the target
const TELEPORT = 1 // m in one frame: a teleport (burrow hop, respawn, pin), not motion
const STICK = 4 // force pressing you into the towel's face, so you don't drift off it
// Grab zone (where a grab starts) and hold zone (where a grip survives) round the towel's face: the hold zone is wider,
// so a grip doesn't flicker at the edge. out = distance off the face you climb on.
const GRAB = { outMin: 0, outMax: 1.4, side: 0.4, below: 0.5 }
const HOLD = { outMin: -0.4, outMax: 1.9, side: 0.7, below: 0.8, above: 0.8 }
const FACING = 0.4 // dot of your facing with "into the towel" needed to grab on
const LET_GO = { push: 22, up: 0.5, regrab: 0.6 } // jump off: impulse away (+ up share), then no grab for this long (s)
const MANTLE = { below: 1.2, over: 0.6, up: 0.25, across: 0.35, inland: 1.5, edge: 0.3 } // (s for up/across; m otherwise)

type Climb = 'none' | 'climbing' | 'hanging' | 'descending' | 'mantling'
let state: Climb = 'none'
/** What the local player is doing on a towel this frame (for the climb animation). */
export const towelClimb = (): Climb => state

const log = (msg: string) => console.log(`[towels] ${msg}`)

function facingOf(rotation: Quaternion) {
  return Vector3.rotate(Vector3.Forward(), rotation)
}

export function setupTowels() {
  const forceOwner = engine.addEntity() // the climb force's source (one towel at a time)
  let gripped: string | null = null
  let gripSide = 1 // which face of the gripped towel you're on: +1 along its `into`, -1 against it
  let gripAge = 0
  let hold = CONTROL.start // learned force that holds you still; kept between climbs
  let lastY: number | null = null
  let lastXZ: { x: number; z: number } | null = null
  let vy = 0
  let vx = 0
  let vz = 0
  let stillFor = 0
  let regrabIn = 0
  let mantleAbort = false
  const entities = new Map<string, Entity>() // resolved once each
  const reported = new Set<string>()
  const towelEntity = (name: string): Entity | null => {
    const known = entities.get(name)
    if (known) return known
    const e = engine.getEntityOrNullByName(name)
    if (e) entities.set(name, e)
    else if (!reported.has(name)) {
      reported.add(name)
      log(`missing entity "${name}"`)
    }
    return e
  }

  // walls: a child of the towel piece with no offset, so the box is the piece's own size and follows it in the editor
  for (const towel of TOWELS) {
    if (!towel.wall) continue
    const piece = towelEntity(towel.name)
    if (!piece) continue
    const wall = engine.addEntity()
    Transform.create(wall, { parent: piece })
    MeshCollider.setBox(wall, ColliderLayer.CL_PHYSICS)
    log(`wall behind ${towel.name}`)
  }

  const release = (why: string) => {
    Physics.removeForceFromPlayer(forceOwner)
    unfreeze('climb')
    if (gripped) log(`let go of ${gripped} (${why}); hold force now ${hold.toFixed(1)}`)
    gripped = null
    if (state !== 'mantling') state = 'none'
  }

  async function mantle(top: Vector3, into: Vector3, from: Vector3) {
    state = 'mantling'
    mantleAbort = false
    // A timed movePlayerTo is cancelled by movement input (and you're holding W), so freeze input for the pull-over.
    // Its own freeze reason: a catch or the ending freezing meanwhile is neither undone by this nor undoes it.
    freeze('mantle')
    const look = Vector3.create(top.x + into.x * 5, top.y + 1, top.z + into.z * 5)
    try {
      // up first, then across, so the move doesn't cut through the edge it's climbing over
      await movePlayerTo({ newRelativePosition: Vector3.create(from.x, top.y + MANTLE.over, from.z), cameraTarget: look, duration: MANTLE.up })
      if (mantleAbort) log('pull-over aborted (caught or frozen)')
      else await movePlayerTo({ newRelativePosition: top, cameraTarget: look, duration: MANTLE.across })
    } catch (err) {
      log(`mantle failed: ${err}`)
    } finally {
      unfreeze('mantle')
      state = 'none'
      regrabIn = LET_GO.regrab
    }
  }

  engine.addSystem((dt) => {
    const t = Transform.getOrNull(engine.PlayerEntity)
    if (!t || dt <= 0) return
    const p = t.position
    // vertical speed from position (smoothed a little: frames are uneven); a teleport frame is skipped, not measured
    const dy = lastY === null ? 0 : p.y - lastY
    const teleported = lastY === null || Math.abs(dy) > TELEPORT || (lastXZ !== null && Math.hypot(p.x - lastXZ.x, p.z - lastXZ.z) > TELEPORT)
    if (!teleported) {
      vy = vy * 0.5 + (dy / dt) * 0.5
      if (lastXZ) {
        vx = vx * 0.5 + ((p.x - lastXZ.x) / dt) * 0.5
        vz = vz * 0.5 + ((p.z - lastXZ.z) / dt) * 0.5
      }
    }
    lastY = p.y
    lastXZ = { x: p.x, z: p.z }
    regrabIn = Math.max(0, regrabIn - dt)

    // a catch or another freeze (intro, burrow, ending) takes over: no grip, and a pull-over stops after its first leg
    // (our own 'climb' and 'mantle' freezes don't count)
    const busy = liftHeld() || frozenBy('mantle', 'climb')
    if (state === 'mantling') {
      if (busy) mantleAbort = true
      return
    }
    if (busy) {
      if (gripped) release(liftHeld() ? 'caught' : 'frozen')
      return
    }

    // (these keep reporting while the 'climb' freeze stops them from walking you: advanced-input, InputModifier)
    const w = inputSystem.isPressed(InputAction.IA_FORWARD)
    const s = inputSystem.isPressed(InputAction.IA_BACKWARD)
    const left = inputSystem.isPressed(InputAction.IA_LEFT)
    const right = inputSystem.isPressed(InputAction.IA_RIGHT)
    const jump = inputSystem.isTriggered(InputAction.IA_JUMP, PointerEventType.PET_DOWN)
    // Jump still held after a grab most likely means the glider is still open (it closes when you let go of jump; a
    // scene can't close it: ./freeze.ts WALK_ONLY). Gliding makes our force 1.5x stronger, so don't learn from it.
    const jumpHeld = inputSystem.isPressed(InputAction.IA_JUMP)
    const facing = facingOf(t.rotation)

    for (const towel of TOWELS) {
      const isMine = gripped === towel.name
      const e = towelEntity(towel.name)
      if (!e) {
        if (isMine) release('towel gone') // never leave the force on for a towel that isn't there
        continue
      }
      if (gripped && !isMine) continue
      const { position: c, scale: sc } = Transform.get(e)
      const rel = Vector3.subtract(p, c)
      // Either face can be climbed: grab on the
      // side you're on, and keep that side for the whole grip. (footSide only names the usual side now.)
      const faceSide = isMine ? gripSide : rel.x * towel.into.x + rel.z * towel.into.z >= 0 ? 1 : -1
      const face = Vector3.scale(towel.into, faceSide) // out of the face you climb on
      const across = Vector3.create(-towel.into.z, 0, towel.into.x) // along the towel's width
      const thick = Math.abs(sc.x * towel.into.x) + Math.abs(sc.z * towel.into.z)
      const width = Math.abs(sc.x * across.x) + Math.abs(sc.z * across.z)
      const bottom = c.y - sc.y / 2
      const topY = c.y + sc.y / 2
      const out = rel.x * face.x + rel.z * face.z - thick / 2 // distance off the face (negative: inside/behind it)
      const along = rel.x * across.x + rel.z * across.z
      const side = Math.abs(along)

      if (!isMine) {
        // grab: on the climbing side, below the pull-over line (so walking past the top edge can't grab and mantle you)
        const inGrab =
          out > GRAB.outMin && out < GRAB.outMax && side < width / 2 + GRAB.side && p.y > bottom - GRAB.below && p.y < topY - MANTLE.below
        if (regrabIn > 0 || !inGrab || !w) continue
        if (facing.x * -face.x + facing.z * -face.z < FACING) continue // must be facing the towel
        gripped = towel.name
        gripSide = faceSide
        gripAge = 0
        stillFor = 0
        vy = 0 // measure afresh from here
        // Walking off while you hold on (S and A/D would walk you off the towel); the forces below move you instead.
        // Walk-only: jump stays live so an open glider closes when you let go of jump.
        freeze('climb')
        log(`grabbed ${towel.name}`)
      }

      // ---- gripping this towel ----
      gripAge += dt
      const inHold =
        out > HOLD.outMin && out < HOLD.outMax && side < width / 2 + HOLD.side && p.y > bottom - HOLD.below && p.y < topY + HOLD.above
      if (!inHold) {
        release('off the towel')
        return
      }
      if (jump) {
        release('jumped')
        regrabIn = LET_GO.regrab
        Physics.applyImpulseToPlayer(Vector3.create(face.x, LET_GO.up, face.z), LET_GO.push)
        return
      }
      if (w && p.y > topY - MANTLE.below) {
        release('top')
        // land where you are along the towel (clamped inside its width), not snapped to its middle
        const keep = Math.max(-(width / 2 - MANTLE.edge), Math.min(width / 2 - MANTLE.edge, along))
        const top = Vector3.create(
          c.x + across.x * keep + towel.into.x * MANTLE.inland,
          topY + 0.3,
          c.z + across.z * keep + towel.into.z * MANTLE.inland
        )
        log(`pulling over the top of ${towel.name}`)
        mantle(top, towel.into, p).catch((err) => log(`mantle: ${err}`))
        return
      }

      const target = w ? SPEED.up : s ? SPEED.down : SPEED.hang
      state = w ? 'climbing' : s ? 'descending' : 'hanging'
      const err = target - vy
      // Learn the hold force only in steady climbing: not just after a grab or on a teleport frame (vy is unsettled),
      // not far from the target (blocked by a shelf overhead, or still swinging in), not in steam (its force adds to
      // ours), and not near the foot (standing on the floor with a grip would teach it a hold force of nothing).
      const learn =
        gripAge > LEARN.after && !teleported && Math.abs(err) < LEARN.maxErr && !inUpdraft() && !jumpHeld && p.y > bottom + 1
      if (learn) hold = Math.min(CONTROL.max, Math.max(CONTROL.min, hold + CONTROL.learn * err * dt))
      const lift = Math.min(CONTROL.cap, Math.max(0, hold + CONTROL.gain * err))
      // Sideways along the towel: A/D steer to a sideways speed, nothing held steers to a stop. You face the towel
      // (f = -face); your right is (f.z, 0, -f.x) in the scene's left-handed axes, i.e. (-face.z, 0, face.x).
      const rightDir = Vector3.create(-face.z, 0, face.x)
      const want = (right ? 1 : 0) - (left ? 1 : 0)
      const vSide = vx * rightDir.x + vz * rightDir.z
      const push = Math.max(-SIDEWAYS.max, Math.min(SIDEWAYS.max, SIDEWAYS.gain * (want * SIDEWAYS.speed - vSide)))
      Physics.applyForceToPlayer(
        forceOwner,
        Vector3.create(-face.x * STICK + rightDir.x * push, lift, -face.z * STICK + rightDir.z * push)
      )
      // standing at the foot (not climbing, not moving): let go, so you walk away normally
      stillFor = !w && Math.abs(vy) < GROUNDED.still && p.y < bottom + 1 ? stillFor + dt : 0
      if (stillFor > GROUNDED.seconds) release('on the ground')
      return
    }
  })
  log(`${TOWELS.length} towel(s), ladder climb`)
}
