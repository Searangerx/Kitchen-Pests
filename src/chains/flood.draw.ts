// Sink Flood visuals (moved out of ../traps.ts): the plug, sink water, the overflow and the floor water,
// plus the tap left running over an open drain (mess 'tap'), his mopping-up, and the dirty plate stack (rung up and
// wobbling on the pass, gone while he carries it, set down by the sink, or smashed: Plate Shards). Glow and hover
// text are done by ../traps.ts. The stack in his hands is drawn by ../chef/client.ts (../chef/carry.ts).
// The plug (not yet seen in-world): the "Sink Plug" piece is where it lives (move it in the Creator Hub),
// in the drain from step 'tap' on, and put away while a player carries it (a copy rides on their head, ../carried.ts).
// Dropped in, it arcs from the carrier's head into the drain; lost (time up, caught, gone) it grows back in at home.
import { Entity, Transform, Material, MaterialTransparencyMode, Tween, TweenSequence, TweenLoop, EasingFunction, TextureWrapMode, VisibilityComponent, GltfContainer, ColliderLayer } from '@dcl/sdk/ecs'
import { Vector2, Vector3, Color3, Color4, Quaternion } from '@dcl/sdk/math'
import { FLOOD_TIMING, flood, PLATE_STACK, PLATES_RUNG, PLATES_CARRIED, PLATES_DOWN, PLATES_BROKEN } from './flood'
import { ChainDraw, find, show, emit, moveTo, scaleTo, log, after, cancelPath, placeAt, tidyHome, popVisible, POP_IN, settle } from './draw-kit'
import { burst } from '../fx'
import { carry, carriedAt } from '../carried'
import type { ChainView } from './types'

// The plates. PLATES_DOWN_AT is a guess at the dish-pit counter beside the sink (tune in-world).
const PLATES_DOWN_AT = Vector3.create(116.5, 14.4, 36.5)
const PLATE_WOBBLE = 4 // degrees each way while rung up
const SHARDS = ['Plate Shards 1', 'Plate Shards 2', 'Plate Shards 3', 'Plate Shards 4']
const SHARD_DROP_FROM = 12 // metres above their landing spots (his palm height-ish) when they scatter
const SHARD_FADE_MS = 700

const PLUG = 'Sink Plug'
const PLUG_SLIDE_MS = 700 // back out of the drain to where it lives (he pulls it, a reset)
const PLUG_DROP = { up: 0.22, down: 0.3, rise: 1.6 } // dropped in by its carrier: seconds up to the top of the arc and down; metres the arc rises
// 2026-11-24 playtest ("picking up the plug knocks you under the map"): the plug was teleported 60 m down, collider
// and all, while carried, and the player standing on it went with it. It now only ever has a pointer collider (you
// can click it, not stand on it), and while carried it stays put, hidden, with no collider at all.
const PLUG_CLICK_ONLY = ColliderLayer.CL_POINTER
function plugCollider(plug: Entity, on: boolean) {
  const g = GltfContainer.getMutableOrNull(plug)
  if (!g) return
  const mask = on ? PLUG_CLICK_ONLY : 0
  if (g.visibleMeshesCollisionMask !== mask) g.visibleMeshesCollisionMask = mask
  if (g.invisibleMeshesCollisionMask !== 0) g.invisibleMeshesCollisionMask = 0
}
// On a reset watched live the water drains instead of vanishing: the floor puddle shrinks and sinks, the basin level
// drops, the overflow sheet thins out (polish pass).
const DRAIN_SECONDS = 0.9
const DRAIN_SINK = 0.35 // metres the floor puddle sinks as it shrinks
const DRAIN_TO = 0.02 // of its size
const SINK_FULL_HEIGHT = 0.17 // water level when full, measured from the "Dish Sink" piece (just over its rim)
// Falling water: a see-through streak texture that scrolls. If it runs the wrong way in-world, flip a speed's sign.
const WATERFALL_TEXTURE = 'assets/Models/kitchen/waterfall.png'
const FALL_SCROLL_SPEED = 0.6 // texture lengths per second down the counter front
const RUN_SCROLL_SPEED = 0.25 // slower across the worktop
// Standing water: a glossy tinted base with two layers of light lines drifting across it in different directions.
const CAUSTICS_TEXTURE = 'assets/Models/kitchen/water_caustics.png'
const RIPPLE_NORMALS = 'assets/Models/kitchen/water_normal.png'
const WATER_TINT = Color4.create(0.26, 0.52, 0.82, 0.7)
// Where the plug seats, measured from the middle of the "Dish Sink" piece (the floor of the front basin). The same
// offset is on the "Dish Sink Glow" piece (the basin outline that shows where to drop it).
const DRAIN_OFFSET = Vector3.create(0, -2.1, -2.95)

const STEPS = flood.steps
const FILLING = STEPS.indexOf('filling')
const TAP = STEPS.indexOf('tap') // from here on the plug is in the drain
const FLOOR_WET = ['flooding', 'spent', 'mopping'] // the floor puddle shows
const SHEET = ['spilling', 'flooding', 'spent'] // the overflow sheet shows
const SINK_SURFACE = ['Sink Water Base', 'Sink Ripples A', 'Sink Ripples B']
const FLOOR_SURFACE = ['Flood Water', 'Flood Ripples A', 'Flood Ripples B']
const OVERFLOW = ['Overflow Fall', 'Overflow Run', 'Overflow Foam']
const WATER_PIECES = [...SINK_SURFACE, ...FLOOR_SURFACE, ...OVERFLOW, 'Tap Stream']
const EMITTERS = ['Tap Splash', 'Overflow Drips', 'Fall Splash', 'Fall Mist']

let shownStep = 0 // index into STEPS of what this client is showing
let plugHome: { position: Vector3; rotation: Quaternion; scale: Vector3 } | null = null
let plugShown: { where: 'home' | 'held' | 'drain'; holder: string } = { where: 'home', holder: '' }
let plugMove = 0 // bumps on every plug redraw, so the second half of a drop-in knows it's still wanted
let waterFull: Vector3 | null = null // floor puddle's size in the editor
let sinkWaterLow: Vector3 | null = null // sink water's resting place on the basin floor
let overflowFull: Vector3 | null = null
let sinkTop: Vector3 | null = null // sink water when full
let drainAt: Vector3 | null = null // where the plug seats
let waterHome: Vector3 | null = null // floor puddle's place in the editor
let drainToken = 0

function rippleNormals(repeats: number) {
  return Material.Texture.Common({ src: RIPPLE_NORMALS, wrapMode: TextureWrapMode.TWM_REPEAT, tiling: Vector2.create(repeats, repeats) })
}

function makeWaterBase(name: string) {
  const e = find(name)
  if (!e) return
  Material.setPbrMaterial(e, {
    albedoColor: WATER_TINT,
    bumpTexture: rippleNormals(2),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    roughness: 0.05,
    metallic: 0.2,
    castShadows: false
  })
}

function makeRipples(name: string, repeats: number, direction: Vector2, speed: number) {
  const e = find(name)
  if (!e) return
  Material.setPbrMaterial(e, {
    texture: Material.Texture.Common({ src: CAUSTICS_TEXTURE, wrapMode: TextureWrapMode.TWM_REPEAT, tiling: Vector2.create(repeats, repeats) }),
    bumpTexture: rippleNormals(repeats),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    roughness: 0.05,
    metallic: 0.2,
    emissiveColor: Color3.create(0.8, 0.92, 1),
    emissiveIntensity: 0.35,
    castShadows: false
  })
  Tween.setTextureMoveContinuous(e, direction, speed)
}

function makeFlowing(name: string, repeatsAlong: number, speed: number) {
  const e = find(name)
  if (!e) return
  Material.setPbrMaterial(e, {
    texture: Material.Texture.Common({ src: WATERFALL_TEXTURE, wrapMode: TextureWrapMode.TWM_REPEAT, tiling: Vector2.create(1, repeatsAlong) }),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    roughness: 0.25,
    metallic: 0,
    emissiveColor: Color3.create(0.55, 0.75, 0.95),
    emissiveIntensity: 0.25,
    castShadows: false
  })
  Tween.setTextureMoveContinuous(e, Vector2.create(0, 1), speed)
}

/** The plug: at home, in the drain, or on a player's head. Drawn from (step, holder) alone, apart from the water
 *  steps, because who's carrying it changes without the step changing. */
function drawPlug(v: ChainView, live: boolean) {
  const plug = find(PLUG)
  if (!plug || !plugHome || !drainAt) return
  const home = plugHome
  const where = STEPS.indexOf(v.step) >= TAP ? 'drain' : v.holder ? 'held' : 'home'
  const holder = where === 'held' ? v.holder ?? '' : ''
  const was = plugShown
  if (live && was.where === where && was.holder === holder) return
  plugShown = { where, holder }
  const move = ++plugMove
  const from = was.where === 'held' ? carriedAt(PLUG) : null // where its carrier had it, before the copy goes
  carry(PLUG, holder, live)
  const t = Transform.getMutable(plug)
  if (where === 'held') {
    // hidden where it lives, with no collider, until it's dropped in or lost (never moved: see PLUG_CLICK_ONLY)
    placeAt(plug, home.position, home.rotation)
    VisibilityComponent.createOrReplace(plug, { visible: false })
    plugCollider(plug, false)
    return
  }
  plugCollider(plug, true)
  const to = where === 'drain' ? drainAt : home.position
  if (live && was.where === 'held' && where === 'drain' && from) {
    // its carrier drops it in: up off their head and down into the drain
    VisibilityComponent.createOrReplace(plug, { visible: true })
    t.scale = home.scale
    const top = Vector3.create((from.x + to.x) / 2, Math.max(from.y, to.y) + PLUG_DROP.rise, (from.z + to.z) / 2)
    placeAt(plug, from, home.rotation)
    moveTo(plug, from, top, PLUG_DROP.up, true, EasingFunction.EF_EASEOUTQUAD)
    after(PLUG_DROP.up, () => {
      if (move === plugMove) moveTo(plug, top, to, PLUG_DROP.down, true, EasingFunction.EF_EASEINQUAD)
    })
    const wet = v.step === 'filling' // the tap was already running: it lands in the stream
    after(PLUG_DROP.up + PLUG_DROP.down, () => {
      if (move === plugMove) burst(wet ? 'splash' : 'sparkle', Vector3.create(to.x, to.y + 0.4, to.z), wet ? 0.5 : 0.35)
    })
  } else if (live && was.where === 'held') {
    // lost on the way (time up, caught, gone): it grows back in where it lives
    placeAt(plug, to, home.rotation)
    popVisible(plug, true, true, home.scale)
  } else if (live && was.where !== where) {
    // out of the drain and back (he pulled it, a reset), or straight in (picked up and dropped between two looks)
    VisibilityComponent.createOrReplace(plug, { visible: true })
    t.scale = home.scale
    moveTo(plug, was.where === 'drain' ? drainAt : home.position, to, PLUG_SLIDE_MS / 1000, true)
  } else {
    placeAt(plug, to, home.rotation)
    t.scale = home.scale
    VisibilityComponent.createOrReplace(plug, { visible: true })
  }
}

/** Back to a dry sink (the plug is drawn apart: drawPlug). */
function drawDry() {
  const sinkWater = find('Sink Water')
  for (const name of WATER_PIECES) show(name, false)
  for (const name of EMITTERS) emit(name, false)
  if (sinkWater && sinkWaterLow) {
    Tween.deleteFrom(sinkWater)
    Transform.getMutable(sinkWater).position = sinkWaterLow
  }
}

/** Draw the start of one step. animate = we're watching it happen live. */
function drawStep(index: number, animate: boolean) {
  const sinkWater = find('Sink Water')
  const overflow = find('Sink Overflow')
  const water = find('Flood Water')
  switch (STEPS[index]) {
    case 'tap': // the plug is in the drain (drawPlug)
      break
    case 'filling': // tap on, basin filling
      show('Tap Stream', true)
      for (const name of SINK_SURFACE) show(name, true)
      emit('Tap Splash', true)
      if (sinkWater && sinkWaterLow && sinkTop)
        moveTo(sinkWater, sinkWaterLow, sinkTop, FLOOD_TIMING.fillSeconds, animate, EasingFunction.EF_LINEAR)
      break
    case 'spilling': // running over the counter edge
      for (const name of OVERFLOW) show(name, true)
      emit('Overflow Drips', true)
      if (overflow && overflowFull)
        scaleTo(overflow, Vector3.create(overflowFull.x, overflowFull.y * 0.02, overflowFull.z), overflowFull, FLOOD_TIMING.overflowSeconds, animate, EasingFunction.EF_EASEQUAD)
      break
    case 'flooding': // spreading across the floor
      emit('Fall Splash', true)
      emit('Fall Mist', true)
      for (const name of FLOOR_SURFACE) show(name, true)
      if (water && waterFull) {
        const start = Vector3.create(waterFull.x * FLOOD_TIMING.startSize, waterFull.y, waterFull.z * FLOOD_TIMING.startSize)
        scaleTo(water, start, waterFull, FLOOD_TIMING.spreadSeconds, animate)
      }
      break
    case 'spent': // he slipped; the water stays until the reset
      break
    case 'mopping': // he mops: the overflow stops and the floor water shrinks away (gone for a late joiner)
      for (const name of OVERFLOW) show(name, false)
      for (const name of ['Overflow Drips', 'Fall Splash', 'Fall Mist']) emit(name, false)
      if (water && waterFull && animate) {
        show('Flood Water', true)
        scaleTo(water, waterFull, Vector3.scale(waterFull, 0.02), FLOOD_TIMING.mopSeconds, true, EasingFunction.EF_EASEINQUAD)
        burst('splash', Vector3.create(Transform.get(water).position.x, 0.4, Transform.get(water).position.z), 0.6)
      } else for (const name of FLOOR_SURFACE) show(name, false)
      break
    case 'mopped': // floor dry, tap off; the basin is still full and the plug still in
      for (const name of [...FLOOR_SURFACE, ...OVERFLOW, 'Tap Stream']) show(name, false)
      for (const name of EMITTERS) emit(name, false)
      if (water && waterFull) scaleTo(water, waterFull, waterFull, 0, false)
      break
  }
}

/** Watched live, a reset: the water drains away instead of vanishing (pieces already hidden by drawDry are shown
 *  again for the length of the drain). `before`: the water as it was just before drawDry. */
function drain(was: number, target: number, before: { water: Vector3 | null; sink: Vector3 | null }) {
  const water = find('Flood Water')
  const sinkWater = find('Sink Water')
  const overflow = find('Sink Overflow')
  const t = ++drainToken
  const wasStep = STEPS[was]
  // (the plug comes back out of the drain in drawPlug)
  // the floor puddle shrinks and sinks
  if (water && waterFull && waterHome && before.water && FLOOR_WET.includes(wasStep) && !FLOOR_WET.includes(STEPS[target])) {
    for (const name of FLOOR_SURFACE) show(name, true)
    cancelPath(water)
    Tween.deleteFrom(water)
    Tween.createOrReplace(water, {
      mode: Tween.Mode.MoveRotateScale({
        position: { start: waterHome, end: Vector3.add(waterHome, Vector3.create(0, -DRAIN_SINK, 0)) },
        scale: { start: before.water, end: Vector3.create(waterFull.x * DRAIN_TO, waterFull.y, waterFull.z * DRAIN_TO) }
      }),
      duration: DRAIN_SECONDS * 1000,
      easingFunction: EasingFunction.EF_EASEINQUAD
    })
    after(DRAIN_SECONDS, () => {
      if (t !== drainToken || !waterHome || !waterFull) return
      if (!FLOOR_WET.includes(STEPS[shownStep])) for (const name of FLOOR_SURFACE) show(name, false)
      placeAt(water, waterHome)
      Transform.getMutable(water).scale = waterFull
    })
  }
  // the basin level drops
  if (sinkWater && sinkWaterLow && before.sink && was >= FILLING && target < FILLING) {
    for (const name of SINK_SURFACE) show(name, true)
    moveTo(sinkWater, before.sink, sinkWaterLow, DRAIN_SECONDS, true, EasingFunction.EF_EASEINQUAD)
    after(DRAIN_SECONDS, () => {
      if (t === drainToken && shownStep < FILLING) for (const name of SINK_SURFACE) show(name, false)
    })
  }
  // the sheet down the counter front thins out
  if (overflow && overflowFull && SHEET.includes(wasStep) && !SHEET.includes(STEPS[target])) {
    for (const name of OVERFLOW) show(name, true)
    scaleTo(overflow, overflowFull, Vector3.create(overflowFull.x, overflowFull.y * 0.02, overflowFull.z), DRAIN_SECONDS * 0.6, true, EasingFunction.EF_EASEINQUAD)
    after(DRAIN_SECONDS * 0.6, () => {
      if (t !== drainToken || !overflowFull) return
      if (!SHEET.includes(STEPS[shownStep])) for (const name of OVERFLOW) show(name, false)
    })
  }
}

// ---- the dirty plate stack ----
let stack: Entity | null = null
let stackHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let stackScale = Vector3.One()
let shards: { e: Entity; home: Vector3; scale: Vector3 }[] = []
let shownFlags = 0

function drawPlates(flags: number, live: boolean) {
  const was = shownFlags
  shownFlags = flags
  const has = (f: number, bit: number) => (f & bit) !== 0
  if (stack) {
    const changed = (flags ^ was) & (PLATES_RUNG | PLATES_CARRIED | PLATES_DOWN | PLATES_BROKEN)
    if (!live || changed) {
      const s = stack
      const visible = !has(flags, PLATES_CARRIED) && !has(flags, PLATES_BROKEN)
      const wasVisible = !has(was, PLATES_CARRIED) && !has(was, PLATES_BROKEN)
      const at = has(flags, PLATES_DOWN) ? PLATES_DOWN_AT : stackHome.position
      const wasAt = has(was, PLATES_DOWN) ? PLATES_DOWN_AT : stackHome.position
      const wobble = () => {
        // rung up: it wobbles on the pass until he comes for it
        const r = stackHome.rotation
        Tween.createOrReplace(s, {
          mode: Tween.Mode.Rotate({
            start: Quaternion.multiply(r, Quaternion.fromEulerDegrees(-PLATE_WOBBLE, 0, PLATE_WOBBLE)),
            end: Quaternion.multiply(r, Quaternion.fromEulerDegrees(PLATE_WOBBLE, 0, -PLATE_WOBBLE))
          }),
          duration: 260,
          easingFunction: EasingFunction.EF_EASESINE
        })
        TweenSequence.createOrReplace(s, { sequence: [], loop: TweenLoop.TL_YOYO })
      }
      if (live && visible && wasVisible && !Vector3.equals(at, wasAt)) {
        // back from the sink to the pass (or the other way): shrinks away and grows back in there
        tidyHome(s, { position: at, rotation: stackHome.rotation }, stackScale)
      } else if (live && visible && !wasVisible) {
        // back on the pass (a fresh stack after the smash, or a dropped plate run): grows in, then wobbles if rung
        placeAt(s, at, stackHome.rotation)
        popVisible(s, true, true, stackScale)
        if (has(flags, PLATES_RUNG)) {
          const rung = shownFlags
          after(POP_IN, () => {
            if (shownFlags === rung && stack) wobble()
          })
        }
      } else if (live && !visible && wasVisible) {
        // he picks it up (the copy in his hand takes over): it shrinks away quickly
        settle(s, { rotation: stackHome.rotation }, false)
        Transform.getMutable(s).rotation = stackHome.rotation
        popVisible(s, false, true, stackScale)
      } else if (has(flags, PLATES_RUNG)) {
        placeAt(s, at, stackHome.rotation)
        Transform.getMutable(s).scale = stackScale
        VisibilityComponent.createOrReplace(s, { visible })
        wobble()
      } else {
        // not rung (a new round's reset among them): stop the yoyo wobble for good. Deleting the tween alone doesn't
        // reliably stop a loop in the Explorer (draw-kit.ts settle), which is why it kept wobbling into the next round.
        settle(s, { position: at, rotation: stackHome.rotation }, live)
        Transform.getMutable(s).scale = stackScale
        VisibilityComponent.createOrReplace(s, { visible })
      }
    }
  }
  const broken = has(flags, PLATES_BROKEN)
  const wasBroken = has(was, PLATES_BROKEN)
  if (live && broken === wasBroken) return
  shards.forEach((s, i) => {
    Tween.deleteFrom(s.e)
    if (broken) {
      VisibilityComponent.createOrReplace(s.e, { visible: true })
      Transform.getMutable(s.e).scale = s.scale
      if (live) {
        // dropped from up in his arms and scattered across the wet floor
        const from = Vector3.create((s.home.x + 110) / 2, SHARD_DROP_FROM, (s.home.z + 38) / 2)
        Tween.createOrReplace(s.e, {
          mode: Tween.Mode.Move({ start: from, end: s.home }),
          duration: 450 + i * 90,
          easingFunction: EasingFunction.EF_EASEOUTBOUNCE
        })
      } else Transform.getMutable(s.e).position = s.home
    } else if (live) {
      // swept up with the water: they shrink away
      Tween.createOrReplace(s.e, { mode: Tween.Mode.Scale({ start: s.scale, end: Vector3.scale(s.scale, 0.01) }), duration: SHARD_FADE_MS, easingFunction: EasingFunction.EF_EASEINQUAD })
    } else {
      VisibilityComponent.createOrReplace(s.e, { visible: false })
      const t = Transform.getMutable(s.e)
      t.position = s.home
      t.scale = s.scale
    }
  })
  if (live && broken && shards.length) burst('sparkle', Vector3.create(110, 1.5, 36.5), 1.6)
}

export const floodDraw: ChainDraw = {
  setup() {
    const plug = find(PLUG)
    const tap = find('Dish Tap')
    const water = find('Flood Water')
    const sink = find('Dish Sink')
    const sinkWater = find('Sink Water')
    const overflow = find('Sink Overflow')
    find('Tap Stream')
    if (!plug || !tap || !water || !sink || !sinkWater || !overflow) return false
    const pt = Transform.get(plug)
    plugHome = { position: Vector3.clone(pt.position), rotation: pt.rotation, scale: Vector3.clone(pt.scale) }
    plugCollider(plug, true)
    plugShown = { where: 'home', holder: '' }
    waterFull = Vector3.clone(Transform.get(water).scale)
    waterHome = Vector3.clone(Transform.get(water).position)
    sinkWaterLow = Vector3.clone(Transform.get(sinkWater).position)
    overflowFull = Vector3.clone(Transform.get(overflow).scale)
    const sinkPos = Transform.get(sink).position
    sinkTop = Vector3.create(sinkWaterLow.x, sinkPos.y + SINK_FULL_HEIGHT, sinkWaterLow.z)
    drainAt = Vector3.add(sinkPos, DRAIN_OFFSET)
    makeFlowing('Overflow Fall', 2, FALL_SCROLL_SPEED)
    makeFlowing('Overflow Run', 0.4, RUN_SCROLL_SPEED)
    makeWaterBase('Sink Water Base')
    makeRipples('Sink Ripples A', 1.2, Vector2.create(1, 0.35), 0.05)
    makeRipples('Sink Ripples B', 1.9, Vector2.create(-0.45, 1), 0.035)
    makeRipples('Flood Ripples A', 1.6, Vector2.create(1, 0.3), 0.045)
    makeRipples('Flood Ripples B', 2.3, Vector2.create(-0.4, 1), 0.03)
    drawDry()
    // the plates (optional: without them the plate step just isn't drawn)
    stack = find(PLATE_STACK)
    if (stack) {
      stackHome = { position: Vector3.clone(Transform.get(stack).position), rotation: Transform.get(stack).rotation }
      stackScale = Vector3.clone(Transform.get(stack).scale)
    }
    shards = []
    for (const name of SHARDS) {
      const e = find(name)
      if (!e) continue
      const t = Transform.get(e)
      shards.push({ e, home: Vector3.clone(t.position), scale: Vector3.clone(t.scale) })
      VisibilityComponent.createOrReplace(e, { visible: false })
    }
    return true
  },

  draw(v, live) {
    const target = STEPS.indexOf(v.step)
    if (target < 0) return
    if (target < shownStep || !live) {
      // reset, or catching up on arrival: rebuild from dry, snapping every step; a reset watched live then drains
      // the water away instead of leaving it to vanish
      const w = find('Flood Water')
      const sw = find('Sink Water')
      const before = { water: w ? Vector3.clone(Transform.get(w).scale) : null, sink: sw ? Vector3.clone(Transform.get(sw).position) : null }
      const was = shownStep
      drawDry()
      for (let i = 1; i <= target; i++) drawStep(i, false)
      if (live) drain(was, target, before)
    } else {
      for (let i = shownStep + 1; i <= target; i++) drawStep(i, true)
    }
    shownStep = target
    drawPlug(v, live)
    drawPlates(v.flags, live)
    // the tap left running over an open drain: the stream and splash, but the basin stays empty
    if (target < FILLING) {
      const running = v.mess === 'tap'
      show('Tap Stream', running)
      emit('Tap Splash', running)
    }
    log(`flood: ${v.step}${v.mess ? ` (mess ${v.mess})` : ''}${v.holder ? ` (plug carried by ${v.holder.slice(0, 8)})` : ''}${live ? '' : ' (caught up)'}`)
  }
}
