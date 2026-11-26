// Walk-in Lock-in visuals: the door standing open on its wedge, the wedge kicked away, the door slamming
// shut (and rattling while he bangs on it), the thermostat dial turned to cold, the frost, and the door bursting open.
// Glow and hover text are done by ../traps.ts. A pure function of the chain's view; tweens and bursts only on live
// changes, except the frost mist of mess 'frost', which puffs while the mess shows (late joiners see it too).
// Pieces (found by name): "Walk-in Door Leaf" (placed shut in the Creator Hub: hinge on its z 21 edge; open is 85
// degrees further round, into the room), "Door Wedge", "Thermostat Dial". The chef himself is hidden by
// ../chef/client.ts while his mode is 'inside'.
import { engine, Entity, Transform, EasingFunction, VisibilityComponent } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { walkinLook, WEDGE, DIAL, DOOR_STOP } from './walkin'
import type { ChainView } from './types'
import { ChainDraw, find, log, after, placeAt, rockLoop, turnTo, moveTo, settle } from './draw-kit'
import { burst } from '../fx'

const DOOR = 'Walk-in Door Leaf'
// The PVC strip curtain in the doorway (art/p_walkin_strips.py, 2026-11-24): it hangs just in front of where the shut
// leaf sits, so it's hidden while the door is shut and shows again once it has swung open. Optional piece.
const STRIPS = 'Walk-in Strips'
const OPEN_TURN = Quaternion.fromEulerDegrees(0, -85, 0) // from shut (yaw -90) to open (yaw -175)
const SLAM_SECONDS = 0.45
const DRIFT_TURN = Quaternion.fromEulerDegrees(0, 3, 0) // the kicked-out door's drift toward shut (sign: flip if it swings into the room)
const DRIFT_MS = 1500
const BURST_SECONDS = 0.3
const SHOULDER_SECONDS = 0.7
const RATTLE = { degrees: -2.5, ms: 110 } // he bangs on it from inside
const WEDGE_KICK = Vector3.create(4, 0, -6) // from home: where the kicked wedge ends up (open floor, off his path)
const WEDGE_KICK_SPIN = Quaternion.fromEulerDegrees(0, 140, 0)
const DIAL_COLD = Quaternion.fromEulerDegrees(0, 0, -120) // turned round on its face
const DOORWAY_MIST = Vector3.create(5, 6, 14) // in front of the doorway (z 7-21), where the cold pours out
const DOOR_FOOT = Vector3.create(6, 0.5, 18) // the slam's dust
const MIST_EVERY = 2.2 // seconds between mist puffs while the frost mess shows

let door: Entity | null = null
let strips: Entity | null = null
let wedge: Entity | null = null
let dial: Entity | null = null
let doorShut = Quaternion.Identity()
let doorOpen = Quaternion.Identity()
let wedgeHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let wedgeOut = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let dialHome = Quaternion.Identity()
let shown: ChainView | null = null
let mist = false
let slamToken = 0
let stripToken = 0

const showStrips = (on: boolean) => {
  if (strips) VisibilityComponent.createOrReplace(strips, { visible: on })
}

function drawDoor(v: ChainView, was: ChainView | null, live: boolean) {
  if (!door) return
  const shut = walkinLook.doorShut(v)
  const wasShut = was ? walkinLook.doorShut(was) : !shut
  if (shut) showStrips(false) // at once: the slamming leaf swings into the strips' space
  else if (live && wasShut) {
    const opening = ++stripToken
    after(SHOULDER_SECONDS, () => opening === stripToken && showStrips(true)) // once it has swung clear
  } else showStrips(true)
  if (shut) stripToken++
  if (shut) {
    if (live && !wasShut) {
      turnTo(door, doorOpen, doorShut, SLAM_SECONDS, true, EasingFunction.EF_EASEINQUAD)
      const slam = ++slamToken
      after(SLAM_SECONDS, () => {
        burst('dust', DOOR_FOOT, 1.4)
        // only if it's still shut (unguarded, a door that opened within the slam started rattling after,
        // and rattled open for the rest of the fight)
        if (door && slam === slamToken) rockLoop(door, doorShut, Quaternion.Identity(), Quaternion.fromEulerDegrees(0, RATTLE.degrees, 0), RATTLE.ms)
      })
    } else if (!live || !wasShut) {
      placeAt(door, Transform.get(door).position, doorShut)
      rockLoop(door, doorShut, Quaternion.Identity(), Quaternion.fromEulerDegrees(0, RATTLE.degrees, 0), RATTLE.ms)
    }
    return
  }
  slamToken++ // open: a rattle still waiting to start is off
  if (live && wasShut) {
    // bursting out frozen (fast), or shouldered open
    const fast = v.step === 'burst'
    turnTo(door, doorShut, doorOpen, fast ? BURST_SECONDS : SHOULDER_SECONDS, true, fast ? EasingFunction.EF_EASEOUTBACK : EasingFunction.EF_EASEOUTQUAD)
    if (fast) {
      burst('frost', DOORWAY_MIST, 1.8)
      after(0.9, () => burst('frost', Vector3.create(DOOR_STOP.x, 10, DOOR_STOP.z), 1.6))
      after(0.4, () => burst('splash', Vector3.create(DOOR_STOP.x + 2, 0.4, DOOR_STOP.z), 0.6)) // the milk
    } else burst('dust', DOOR_FOOT, 0.8)
  } else if (!live || wasShut || was === null) placeAt(door, Transform.get(door).position, doorOpen)
  // Armed tell (2026-11-25): with the wedge kicked out the door drifts a little on its hinge, as if it wants to swing
  // shut. Stopped with settle (a looping tween isn't reliably stopped by removing it: draw-kit.ts settle).
  const drifting = v.step === 'kicked'
  const wasDrifting = was?.step === 'kicked'
  if (drifting && (!wasDrifting || !live)) {
    if (live && wasShut) after(SHOULDER_SECONDS, () => shown?.step === 'kicked' && door && rockLoop(door, doorOpen, Quaternion.Identity(), DRIFT_TURN, DRIFT_MS))
    else rockLoop(door, doorOpen, Quaternion.Identity(), DRIFT_TURN, DRIFT_MS)
  } else if (!drifting && wasDrifting && !shut) settle(door, { rotation: doorOpen }, live)
}

function drawWedge(v: ChainView, was: ChainView | null, live: boolean) {
  if (!wedge) return
  const out = walkinLook.wedgeOut(v)
  const wasOut = was ? walkinLook.wedgeOut(was) : !out
  if (out === wasOut && live) return
  const to = out ? wedgeOut : wedgeHome
  if (live) {
    moveTo(wedge, out ? wedgeHome.position : wedgeOut.position, to.position, out ? 0.6 : 0.9, true)
    Transform.getMutable(wedge).rotation = to.rotation
    if (out) burst('dust', Vector3.add(wedgeHome.position, Vector3.create(0, 0.5, 0)), 0.5)
  } else placeAt(wedge, to.position, to.rotation)
}

function drawDial(v: ChainView, was: ChainView | null, live: boolean) {
  if (!dial) return
  const cold = walkinLook.cold(v)
  const wasCold = was ? walkinLook.cold(was) : !cold
  if (cold === wasCold && live) return
  const coldRot = Quaternion.multiply(dialHome, DIAL_COLD)
  turnTo(dial, cold ? dialHome : coldRot, cold ? coldRot : dialHome, 0.5, live, EasingFunction.EF_EASEOUTBACK)
  if (live && cold) {
    const at = Transform.get(dial).position
    burst('frost', Vector3.create(at.x + 1, at.y, at.z), 0.6)
    if (v.step === 'cold') after(0.3, () => burst('frost', DOORWAY_MIST, 1.5)) // the cold pours round the shut door
  }
}

export const walkinDraw: ChainDraw = {
  setup() {
    door = find(DOOR)
    strips = engine.getEntityOrNullByName(STRIPS) // optional: no error if it's not in the scene
    wedge = find(WEDGE)
    dial = find(DIAL)
    if (!door || !wedge || !dial) return false
    doorShut = Transform.get(door).rotation
    doorOpen = Quaternion.multiply(doorShut, OPEN_TURN)
    const w = Transform.get(wedge)
    wedgeHome = { position: Vector3.clone(w.position), rotation: w.rotation }
    wedgeOut = { position: Vector3.add(w.position, WEDGE_KICK), rotation: Quaternion.multiply(w.rotation, WEDGE_KICK_SPIN) }
    dialHome = Transform.get(dial).rotation
    // the frost mess: a cold mist puffs out of the doorway while it shows
    let mistClock = 0
    engine.addSystem((dt) => {
      if (!mist) return
      mistClock -= dt
      if (mistClock > 0) return
      mistClock = MIST_EVERY
      burst('frost', DOORWAY_MIST, 1.2)
    })
    return true
  },

  draw(v, live) {
    const was = shown
    shown = v
    drawDoor(v, was, live)
    drawWedge(v, was, live)
    drawDial(v, was, live)
    mist = walkinLook.mist(v) && !v.off
    log(`walkin: ${v.step}${v.mess ? ` (mess ${v.mess})` : ''}${v.off ? ' (off this fight)' : ''}${live ? '' : ' (caught up)'}`)
  }
}
