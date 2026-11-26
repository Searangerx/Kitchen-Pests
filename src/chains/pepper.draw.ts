// Pepper Sneeze visuals: the pan hook swung open and the pan swaying loose over the prep table, the
// pepper mill lid sitting askew, the pepper cloud and the sneeze, and the pan dropping onto his head and the floor.
// Glow and hover text are done by ../traps.ts. A pure function of the chain's view; tweens and bursts only on live
// changes (the sway is a looping tween, so late joiners see it too).
// Pieces (found by name): "Hook Pan" (origin at its handle, hanging down), "Pan Hook", "Pepper Mill", "Pepper Mill Lid".
import { engine, Entity, Transform, Tween, TweenSequence, EasingFunction } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { HOOK_PAN, PEPPER_MILL, pepperLook, PREP_STOP } from './pepper'
import type { ChainView } from './types'
import { ChainDraw, find, log, after, placeAt, rockLoop, turnTo, moveTurn, cancelPath, tidyHome, TIDY_SECONDS } from './draw-kit'
import { burst } from '../fx'

const HOOK_OPEN = Quaternion.fromEulerDegrees(0, 0, 75) // the hook swung out of the pan's handle
const PAN_LOOSE_DROP = Vector3.create(0, -0.3, 0) // it slips down off the hook a little
const SWAY = { degrees: 7, ms: 750 } // swinging loose
const SWAY_HARD = { degrees: 14, ms: 300 } // the sneeze shakes the table
const LID_ASKEW = Vector3.create(0.35, 0.25, 0.1)
const LID_ASKEW_TURN = Quaternion.fromEulerDegrees(14, 30, 8)
// his head at the prep-table stop (60, 24; ~28 m tall), a little toward the table; then the floor beside him
const HEAD = Vector3.create(PREP_STOP.x, 28.5, PREP_STOP.z + 2)
const PAN_FLOOR = Vector3.create(PREP_STOP.x + 4, 0.3, PREP_STOP.z - 4)
const PAN_FLOOR_TURN = Quaternion.fromEulerDegrees(90, 30, 0) // lying flat
const FACE = Vector3.create(PREP_STOP.x + 2, 23, PREP_STOP.z + 3) // the sneeze comes out about here

let pan: Entity | null = null
let hook: Entity | null = null
let mill: Entity | null = null
let lid: Entity | null = null
let panHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let panScale = Vector3.One()
let hookHome = Quaternion.Identity()
let lidHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let shown: ChainView | null = null
const WISP = { every: 3, lift: 0.8, size: 0.35 } // seconds between wisps; metres above the lid; burst size

function sway(e: Entity, home: Quaternion, s: { degrees: number; ms: number }) {
  rockLoop(e, home, Quaternion.fromEulerDegrees(-s.degrees, 0, s.degrees / 3), Quaternion.fromEulerDegrees(s.degrees, 0, -s.degrees / 3), s.ms)
}

function drawPan(v: ChainView, was: ChainView | null, live: boolean) {
  if (!pan || !hook) return
  const fallen = v.step === 'fallen'
  const loose = pepperLook.panLoose(v) || fallen
  const wasLoose = was ? pepperLook.panLoose(was) || was.step === 'fallen' : !loose
  // the hook
  if (loose !== wasLoose || !live) turnTo(hook, loose ? hookHome : Quaternion.multiply(hookHome, HOOK_OPEN), loose ? Quaternion.multiply(hookHome, HOOK_OPEN) : hookHome, 0.4, live, EasingFunction.EF_EASEOUTBACK)
  // the pan
  if (fallen) {
    if (live && was?.step !== 'fallen') {
      const from = Transform.get(pan).position
      cancelPath(pan)
      Tween.deleteFrom(pan)
      TweenSequence.deleteFrom(pan)
      Tween.createOrReplace(pan, { mode: Tween.Mode.Move({ start: from, end: HEAD }), duration: 380, easingFunction: EasingFunction.EF_EASEINQUAD })
      TweenSequence.createOrReplace(pan, {
        sequence: [{ mode: Tween.Mode.Move({ start: HEAD, end: PAN_FLOOR }), duration: 700, easingFunction: EasingFunction.EF_EASEOUTBOUNCE }]
      })
      Transform.getMutable(pan).rotation = PAN_FLOOR_TURN
      after(0.38, () => burst('sparkle', HEAD, 1.2)) // CLANG
      after(1.0, () => burst('dust', Vector3.add(PAN_FLOOR, Vector3.create(0, 0.3, 0)), 0.6))
    } else if (!live || was?.step !== 'fallen') placeAt(pan, PAN_FLOOR, PAN_FLOOR_TURN)
    return
  }
  const hard = v.step === 'sneezing' && loose
  const wasHard = was ? was.step === 'sneezing' && wasLoose : !hard
  if (loose && (!live || !wasLoose || hard !== wasHard || was?.step === 'fallen')) {
    Transform.getMutable(pan).position = Vector3.add(panHome.position, PAN_LOOSE_DROP)
    sway(pan, panHome.rotation, hard ? SWAY_HARD : SWAY)
  } else if (!loose && (!live || wasLoose)) {
    if (live && was?.step !== 'fallen') {
      moveTurn(pan, Vector3.add(panHome.position, PAN_LOOSE_DROP), panHome.position, Transform.get(pan).rotation, panHome.rotation, 0.5, true)
    } else if (live) {
      // the reset: it shrinks away on the floor and grows back on its hook
      tidyHome(pan, { position: panHome.position, rotation: panHome.rotation }, panScale)
    } else placeAt(pan, panHome.position, panHome.rotation)
  }
}

function drawLid(v: ChainView, was: ChainView | null, live: boolean) {
  if (!lid) return
  const askew = pepperLook.lidLoose(v)
  const wasAskew = was ? pepperLook.lidLoose(was) : !askew
  if (askew === wasAskew && live) return
  const to = askew
    ? { position: Vector3.add(lidHome.position, LID_ASKEW), rotation: Quaternion.multiply(lidHome.rotation, LID_ASKEW_TURN) }
    : lidHome
  if (live) {
    // loosened quickly; screwed back on over TIDY_SECONDS
    const from = askew ? lidHome : { position: Vector3.add(lidHome.position, LID_ASKEW), rotation: Quaternion.multiply(lidHome.rotation, LID_ASKEW_TURN) }
    moveTurn(lid, from.position, to.position, from.rotation, to.rotation, askew ? 0.35 : TIDY_SECONDS, true)
  } else placeAt(lid, to.position, to.rotation)
}

export const pepperDraw: ChainDraw = {
  setup() {
    pan = find(HOOK_PAN)
    hook = find('Pan Hook')
    mill = find(PEPPER_MILL)
    lid = find('Pepper Mill Lid')
    if (!pan || !hook || !mill || !lid) return false
    const p = Transform.get(pan)
    panHome = { position: Vector3.clone(p.position), rotation: p.rotation }
    panScale = Vector3.clone(p.scale)
    hookHome = Transform.get(hook).rotation
    const l = Transform.get(lid)
    lidHome = { position: Vector3.clone(l.position), rotation: l.rotation }
    // Armed tell (2026-11-25): a loose lid leaks a wisp of pepper every few seconds, so the mill reads as "rigged"
    let wispClock = 0
    engine.addSystem((dt) => {
      const s = shown
      if (!s || s.off || s.step !== 'ready' || !pepperLook.lidLoose(s) || !lid) return
      wispClock += dt
      if (wispClock < WISP.every) return
      wispClock = 0
      burst('pepper', Vector3.add(Transform.get(lid).position, Vector3.create(0, WISP.lift, 0)), WISP.size)
    })
    return true
  },

  draw(v, live) {
    const was = shown
    shown = v
    drawPan(v, was, live)
    drawLid(v, was, live)
    // the pepper: a pinch as he grinds, then the cloud and the sneeze
    if (live && v.step === 'seasoning' && was?.step !== 'seasoning' && mill) {
      burst('pepper', Vector3.add(Transform.get(mill).position, Vector3.create(0, 7, 0)), 0.6)
    }
    if (live && v.step === 'sneezing' && was?.step !== 'sneezing') {
      burst('pepper', FACE, 1.6)
      after(1.9, () => burst('pepper', Vector3.add(FACE, Vector3.create(1.5, -1, 3)), 2.2)) // CHOO
    }
    log(`pepper: ${v.step} flags ${v.flags.toString(2)}${v.off ? ' (off this fight)' : ''}${live ? '' : ' (caught up)'}`)
  }
}
