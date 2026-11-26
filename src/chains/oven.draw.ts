// Oven Mitts visuals: the mitts dragged across into the sink (and gone while he wears or carries them),
// the timer dial wound and ticking back, the timer shaking while it rings, the tray slid out (mitts on) or flung off
// the counter onto the floor (the hit). Glow and hover text are done by ../traps.ts. A pure function of the chain's
// view; tweens and bursts only on live changes.
// Pieces (found by name): "Oven Mitts", "Oven Timer", "Oven Timer Dial", "Oven Tray" (origin at the middle of its
// front edge), "Dish Sink". The tray rests where it's placed in the Creator Hub (everything here is relative to
// that), and has no collisions at all: it must never block the climb up the oven towel or the tunnel there.
import { Entity, Transform, EasingFunction, Tween, TweenSequence, VisibilityComponent, GltfContainer } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { OVEN, OVEN_MITTS, OVEN_TIMER, OVEN_TRAY, ovenLook } from './oven'
import type { ChainView } from './types'
import { ChainDraw, find, log, after, placeAt, rockLoop, turnTo, cancelPath, path, popVisible, tidyHome, settle, TIDY_SECONDS } from './draw-kit'
import { burst } from '../fx'

const MITTS_IN_SINK = Vector3.create(0, -2.0, 2.9) // from the "Dish Sink" piece: the back basin (the sponge is in the front one)
const MITTS_SINK_TURN = Quaternion.fromEulerDegrees(0, 30, 6)
const MITTS_ARC = 14 // metres up at the top of the drag across the kitchen
const MITTS_DRAG_SECONDS = 2.4
const DIAL_WOUND = Quaternion.fromEulerDegrees(0, 270, 0)
const RING = { degrees: 6, ms: 70 }
const TRAY_OUT = Vector3.create(0, 0, -3) // mitts on: slid out toward him over the counter edge (still on the counter)
const TRAY_FLUNG = Vector3.create(0, 3, -4.5) // bare-handed: up and out...
const TRAY_FLOOR = Vector3.create(1.5, -14.15, -7) // ...and down onto the floor in front of the line (y 0.25)
const TRAY_FLOOR_TURN = Quaternion.fromEulerDegrees(12, 25, 8)

const VISIBLE_MITTS = ['idle', 'ticking', 'ringing', 'answering', 'burnt'] // where the mitts piece shows (home or in the sink)

let mitts: Entity | null = null
let timer: Entity | null = null
let dial: Entity | null = null
let tray: Entity | null = null
let mittsHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let mittsSink = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let mittsScale = Vector3.One()
let trayScale = Vector3.One()
let timerHome = Quaternion.Identity()
let dialHome = Quaternion.Identity()
let trayHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let shown: ChainView | null = null

function drawMitts(v: ChainView, was: ChainView | null, live: boolean) {
  if (!mitts) return
  const visible = VISIBLE_MITTS.includes(v.step)
  const wasVisible = !!was && VISIBLE_MITTS.includes(was.step)
  const inSink = ovenLook.hidden(v)
  const wasInSink = was ? ovenLook.hidden(was) && wasVisible : false
  const to = inSink ? mittsSink : mittsHome
  if (live && !visible && wasVisible) {
    // he takes them (puts them on, or fishes them out of the sink): they shrink away into his paws
    popVisible(mitts, false, true, mittsScale)
    return
  }
  if (!visible) {
    popVisible(mitts, false, false, mittsScale)
    return
  }
  if (live && !wasVisible && was) {
    // hung back on the line: they grow back in at home
    placeAt(mitts, to.position, to.rotation)
    popVisible(mitts, true, true, mittsScale)
    return
  }
  if (!live || !wasVisible || !was) popVisible(mitts, true, false, mittsScale) // (not on every redraw: it would stop a drag)
  if (live && inSink !== wasInSink && was) {
    // dragged across the kitchen into the sink, in an arc (or, on the reset, back out of it the same way)
    const from = inSink ? mittsHome.position : mittsSink.position
    const mid = Vector3.create((from.x + to.position.x) / 2, Math.max(from.y, to.position.y) + MITTS_ARC, (from.z + to.position.z) / 2)
    const seconds = inSink ? MITTS_DRAG_SECONDS : Math.max(TIDY_SECONDS * 2, MITTS_DRAG_SECONDS * 0.6)
    Transform.getMutable(mitts).rotation = to.rotation
    path(mitts, [from, mid, to.position], [seconds / 2, seconds / 2])
    if (inSink) after(MITTS_DRAG_SECONDS, () => burst('splash', Vector3.add(to.position, Vector3.create(0, 1, 0)), 0.35))
  } else if (!live || inSink !== wasInSink || !was) placeAt(mitts, to.position, to.rotation)
}

function drawTimer(v: ChainView, was: ChainView | null, live: boolean) {
  if (!timer || !dial) return
  const wound = Quaternion.multiply(dialHome, DIAL_WOUND)
  // the dial: wound when the timer is set, ticks back to zero over the 8 s (live), at zero otherwise
  if (v.step === 'ticking') {
    if (live && was?.step !== 'ticking') {
      Tween.deleteFrom(dial)
      Tween.createOrReplace(dial, { mode: Tween.Mode.Rotate({ start: wound, end: dialHome }), duration: OVEN.tickSeconds * 1000, easingFunction: EasingFunction.EF_LINEAR })
    } else if (!live) turnTo(dial, wound, wound, 0, false)
  } else if (!live || was?.step === 'ticking') turnTo(dial, dialHome, dialHome, 0, false)
  // the body shakes while it rings (until he gets there)
  const ringing = v.step === 'ringing' || v.step === 'answering'
  const wasRinging = was ? was.step === 'ringing' || was.step === 'answering' : !ringing
  if (ringing && (!live || !wasRinging)) rockLoop(timer, timerHome, Quaternion.fromEulerDegrees(0, -RING.degrees, RING.degrees / 2), Quaternion.fromEulerDegrees(0, RING.degrees, -RING.degrees / 2), RING.ms)
  else if (!ringing && (!live || wasRinging)) settle(timer, { rotation: timerHome }, live) // the shake ends for good
}

function drawTray(v: ChainView, was: ChainView | null, live: boolean) {
  if (!tray) return
  const home = trayHome
  const out = Vector3.add(home.position, TRAY_OUT)
  const floor = Vector3.add(home.position, TRAY_FLOOR)
  const floorTurn = Quaternion.multiply(home.rotation, TRAY_FLOOR_TURN)
  const step = v.step
  const wasStep = was?.step ?? ''
  if (step === 'burnt') {
    if (live && wasStep !== 'burnt') {
      // he grabs it bare-handed and flings it: up, out, and clattering onto the floor
      const flung = Vector3.add(home.position, TRAY_FLUNG)
      cancelPath(tray)
      Tween.createOrReplace(tray, { mode: Tween.Mode.Move({ start: home.position, end: flung }), duration: 350, easingFunction: EasingFunction.EF_EASEOUTQUAD })
      TweenSequence.createOrReplace(tray, {
        sequence: [{ mode: Tween.Mode.Move({ start: flung, end: floor }), duration: 650, easingFunction: EasingFunction.EF_EASEOUTBOUNCE }]
      })
      Transform.getMutable(tray).rotation = floorTurn
      burst('smoke', Vector3.add(home.position, Vector3.create(0, 2, 0)), 0.8)
      after(0.7, () => burst('dust', Vector3.add(floor, Vector3.create(0, 0.5, 0)), 0.7))
    } else if (!live) placeAt(tray, floor, floorTurn)
    return
  }
  if (step === 'serving') {
    if (live && wasStep !== 'serving') {
      cancelPath(tray)
      Tween.deleteFrom(tray)
      TweenSequence.deleteFrom(tray)
      Tween.createOrReplace(tray, { mode: Tween.Mode.Move({ start: home.position, end: out }), duration: 900, easingFunction: EasingFunction.EF_EASEOUTQUAD })
    } else if (!live) placeAt(tray, out, home.rotation)
    return
  }
  // at rest: back in (slid back if we watched him take it out; snapped home after the floor)
  if (live && wasStep === 'serving') {
    cancelPath(tray)
    Tween.deleteFrom(tray)
    TweenSequence.deleteFrom(tray)
    Tween.createOrReplace(tray, { mode: Tween.Mode.Move({ start: out, end: home.position }), duration: 900, easingFunction: EasingFunction.EF_EASEQUAD })
    Transform.getMutable(tray).rotation = home.rotation
  } else if (live && wasStep === 'burnt') {
    // the reset: it shrinks away on the floor and grows back in the oven
    tidyHome(tray, { position: home.position, rotation: home.rotation }, trayScale)
  } else if (!live || wasStep === 'burnt') placeAt(tray, home.position, home.rotation)
}

export const ovenDraw: ChainDraw = {
  setup() {
    mitts = find(OVEN_MITTS)
    timer = find(OVEN_TIMER)
    dial = find('Oven Timer Dial')
    tray = find(OVEN_TRAY)
    const sink = find('Dish Sink')
    if (!mitts || !timer || !dial || !tray || !sink) return false
    const m = Transform.get(mitts)
    mittsHome = { position: Vector3.clone(m.position), rotation: m.rotation }
    mittsScale = Vector3.clone(m.scale)
    mittsSink = { position: Vector3.add(Transform.get(sink).position, MITTS_IN_SINK), rotation: Quaternion.multiply(m.rotation, MITTS_SINK_TURN) }
    timerHome = Transform.get(timer).rotation
    dialHome = Transform.get(dial).rotation
    const t = Transform.get(tray)
    trayHome = { position: Vector3.clone(t.position), rotation: t.rotation }
    trayScale = Vector3.clone(t.scale)
    const g = GltfContainer.getMutableOrNull(tray)
    if (g) g.visibleMeshesCollisionMask = 0 // never blocks the oven towel climb / the tunnel by the oven door
    return true
  },

  draw(v, live) {
    const was = shown
    shown = v
    drawMitts(v, was, live)
    drawTimer(v, was, live)
    drawTray(v, was, live)
    log(`oven: ${v.step}${v.flags ? ' (mitts hidden)' : ''}${v.off ? ' (off this fight)' : ''}${live ? '' : ' (caught up)'}`)
  }
}
