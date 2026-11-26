// Client helpers for drawing chains (./<id>.draw.ts). All pieces live in the Creator Hub and are found by name, so
// they can be moved there freely.
// Polish pass (none of it seen in-world yet): pulsing glows, beacons over the nearest next steps, press
// feedback (squash / shake), and transitions for props that used to pop (tidyHome, popVisible, path, moveTurn).
// Everything animated here plays only when a draw passes live = true; the snap paths are unchanged for late joiners.
import {
  engine,
  Entity,
  Transform,
  VisibilityComponent,
  Tween,
  TweenSequence,
  TweenLoop,
  TweenState,
  EasingFunction,
  PointerEvents,
  ParticleSystem,
  PBParticleSystem,
  MeshRenderer,
  Material,
  GltfNodeModifiers
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import type { ChainView } from './types'

// ---- Polish tunables (first guesses; nothing here has been seen in-world) ----
export const TIDY_SECONDS = 0.6 // a prop going home on a reset (slide, or shrink away and grow back in)
const POP_IN_SECONDS = 0.35 // a prop appearing (grows in)
const POP_OUT_SECONDS = 0.25 // a prop disappearing (shrinks away, then hidden)
const POP_SMALL = 0.01 // the scale it grows from / shrinks to
// The "press me" glow shells breathe: a looping scale tween on each shown glow (renderer-side, so no per-frame cost).
export const GLOW_PULSE = true
const GLOW_PULSE_SCALE = 1.07 // x the shell's own scale at the top of the breath
const GLOW_PULSE_MS = 650 // one way
// Press feedback on the pressed prop (skipped while the prop is already tweening, e.g. a swaying pan)
const SQUASH = { seconds: 0.3, amount: 0.16 } // a right press: squash and stretch
const SHAKE = { seconds: 0.4, degrees: 6, wobbles: 3 } // a refused press: a little "no" shake about its up axis
// Beacons: a slow-bobbing glowing arrow over the local player's nearest next steps, spottable across the room.
// 2026-11-25: off. The arrows over the next props pointed the way for players who should be working it out; the
// colour-coded glows (setGlow colour) are the only marker now.
export const BEACONS = false // false: no beacons at all
const BEACON_COUNT = 3 // at most this many at once (the nearest)
const BEACON_LIFT = 7 // metres above the prop's origin
const BEACON_BOB = 1.2 // metres up and down
const BEACON_BOB_MS = 1100 // one way
const BEACON_SIZE = 2.2 // the arrow head's width and height in metres
const BEACON_COLOUR = Color3.create(1, 0.78, 0.2) // the tracker's gold
const BEACON_GLOW = 2.5 // emissive intensity
const BEACON_EVERY = 0.5 // seconds between re-picking the nearest props
const BEACON_HIDE_WITHIN = 3 // metres: standing right at the prop, its beacon goes (the glow is enough)

/** A chain's visuals. draw() must rebuild the whole picture from the view when live is false (arriving late). */
export type ChainDraw = { setup(): boolean; draw(v: ChainView, live: boolean): void }

export const log = (msg: string) => console.log(`[traps] ${msg}`)

const reportedMissing = new Set<string>()
export function find(name: string): Entity | null {
  const e = engine.getEntityOrNullByName(name)
  if (!e && !reportedMissing.has(name)) {
    reportedMissing.add(name)
    log(`missing entity "${name}"`)
  }
  return e
}

/** World position of a piece (walks parents; rotation and scale applied). */
export function worldOf(e: Entity): Vector3 | null {
  let t = Transform.getOrNull(e)
  if (!t) return null
  let p = Vector3.clone(t.position)
  let guard = 0
  while (t && t.parent !== undefined && guard++ < 16) {
    const parent = Transform.getOrNull(t.parent)
    if (!parent) break
    p = Vector3.add(parent.position, Vector3.rotate(Vector3.multiply(p, parent.scale), parent.rotation))
    t = parent
  }
  return p
}

// ---- Glows ----
const glowShown = new Map<string, boolean>() // prop -> what we last set (so a redraw doesn't restart the pulse)
const glowBase = new Map<Entity, Vector3>()

/** Every interactive prop has a hidden outline child called "<Prop> Glow". Shown glows breathe (GLOW_PULSE). */
/** colour: RGB 0-1 (ChainDef.colour) recolours the outline's material (GltfNodeModifiers over the whole GLB); left
 *  out, it keeps the gold it was exported with. */
export function setGlow(prop: string, on: boolean, colour?: [number, number, number]) {
  const glow = find(`${prop} Glow`)
  if (!glow) return
  if (on && colour) tintGlow(glow, colour)
  if (glowShown.get(prop) === on) return
  glowShown.set(prop, on)
  VisibilityComponent.createOrReplace(glow, { visible: on })
  if (!GLOW_PULSE) return
  let base = glowBase.get(glow)
  if (!base) {
    base = Vector3.clone(Transform.get(glow).scale)
    glowBase.set(glow, base)
  }
  if (on) {
    Tween.createOrReplace(glow, {
      mode: Tween.Mode.Scale({ start: base, end: Vector3.scale(base, GLOW_PULSE_SCALE) }),
      duration: GLOW_PULSE_MS,
      easingFunction: EasingFunction.EF_EASESINE
    })
    TweenSequence.createOrReplace(glow, { sequence: [], loop: TweenLoop.TL_YOYO })
  } else {
    Tween.deleteFrom(glow)
    TweenSequence.deleteFrom(glow)
    Transform.getMutable(glow).scale = base
  }
}

const GLOW_STRENGTH = 3 // emissive intensity, as the K_Glow material is exported (art/kit.py)
const glowTint = new Map<Entity, string>()
function tintGlow(glow: Entity, c: [number, number, number]) {
  const key = c.join(',')
  if (glowTint.get(glow) === key) return
  glowTint.set(glow, key)
  GltfNodeModifiers.createOrReplace(glow, {
    modifiers: [
      {
        path: '',
        material: {
          material: {
            $case: 'pbr',
            pbr: { albedoColor: Color4.create(c[0], c[1], c[2], 1), emissiveColor: Color3.create(c[0], c[1], c[2]), emissiveIntensity: GLOW_STRENGTH, metallic: 0, roughness: 0.8 }
          }
        }
      }
    ]
  })
}

export function setHoverText(entity: Entity, hoverText: string) {
  const seen = PointerEvents.getOrNull(entity)
  if (!seen || seen.pointerEvents.every((entry) => !entry.eventInfo || entry.eventInfo.hoverText === hoverText)) return
  const pe = PointerEvents.getMutableOrNull(entity)
  if (!pe) return
  for (const entry of pe.pointerEvents) {
    if (entry.eventInfo && entry.eventInfo.hoverText !== hoverText) entry.eventInfo.hoverText = hoverText
  }
}

export function show(name: string, visible: boolean) {
  const e = find(name)
  if (e) VisibilityComponent.createOrReplace(e, { visible })
}

/** Particle emitters are set up in the Creator Hub (tune them there); the code switches them on and off. Budget
 *  (../updraft.ts): an emitter exists only while it's needed. The first call takes a copy of the piece's
 *  ParticleSystem and removes it; on puts it back (active), off stops it and removes it once its last particles are
 *  gone. An idle composite emitter no longer counts against the 8 the scene may have on mobile. */
const stashed = new Map<string, { e: Entity; config: PBParticleSystem; token: number }>()
export function emit(name: string, on: boolean) {
  const e = find(name)
  if (!e) return
  let s = stashed.get(name)
  if (!s) {
    const ps = ParticleSystem.getOrNull(e)
    if (!ps) return
    s = { e, config: JSON.parse(JSON.stringify(ps)) as PBParticleSystem, token: 0 }
    stashed.set(name, s)
    ParticleSystem.deleteFrom(e)
  }
  const mine = s
  const t = ++mine.token
  if (on) {
    if (!ParticleSystem.has(e) || !ParticleSystem.get(e).active) ParticleSystem.createOrReplace(e, { ...mine.config, active: true })
  } else if (ParticleSystem.has(e)) {
    ParticleSystem.getMutable(e).active = false
    after((mine.config.lifetime ?? 2) + 0.3, () => {
      if (mine.token === t && ParticleSystem.has(e)) ParticleSystem.deleteFrom(e)
    })
  }
}

/** Stop a looping prop animation for good and leave the piece at rest (owner: "the blender never stops").
 *  Removing the Tween and TweenSequence components is all the old stops did; this also REPLACES the tween with a short
 *  finite one that ends at the rest pose (no sequence, so nothing loops it), so whatever was still playing, scene-side
 *  or in the renderer, is superseded rather than relied on to notice a removal. Then the components go. Animated
 *  only when watched live; catching up, it just snaps. */
export function settle(e: Entity, to: { position?: Vector3; rotation?: Quaternion }, live = true, seconds = 0.12) {
  const t = cancelPath(e)
  TweenSequence.deleteFrom(e)
  const tr = Transform.get(e)
  if (live && Tween.has(e)) {
    if (to.rotation && !to.position)
      Tween.createOrReplace(e, { mode: Tween.Mode.Rotate({ start: tr.rotation, end: to.rotation }), duration: seconds * 1000, easingFunction: EasingFunction.EF_EASEOUTQUAD })
    else if (to.position && !to.rotation)
      Tween.createOrReplace(e, { mode: Tween.Mode.Move({ start: tr.position, end: to.position }), duration: seconds * 1000, easingFunction: EasingFunction.EF_EASEOUTQUAD })
    else
      Tween.createOrReplace(e, {
        mode: Tween.Mode.MoveRotateScale({ position: { start: tr.position, end: to.position ?? tr.position }, rotation: { start: tr.rotation, end: to.rotation ?? tr.rotation } }),
        duration: seconds * 1000,
        easingFunction: EasingFunction.EF_EASEOUTQUAD
      })
    after(seconds + 0.1, () => {
      if (!current(e, t)) return
      TweenSequence.deleteFrom(e)
      Tween.deleteFrom(e)
      const m = Transform.getMutable(e)
      if (to.position) m.position = to.position
      if (to.rotation) m.rotation = to.rotation
    })
  } else Tween.deleteFrom(e)
  const m = Transform.getMutable(e)
  if (to.position) m.position = to.position
  if (to.rotation) m.rotation = to.rotation
}

// ---- Transitions. Each piece has a token: any new move from this kit cancels a multi-stage one still running. ----
const token = new Map<Entity, number>()
const restoreScale = new Map<Entity, Vector3>() // pieces mid shrink / grow: put back to this scale if cancelled
/** Stop any multi-stage transition on a piece (putting its scale back if one was mid-shrink). Returns the new token. */
export function cancelPath(e: Entity): number {
  const t = (token.get(e) ?? 0) + 1
  token.set(e, t)
  const s = restoreScale.get(e)
  if (s) {
    restoreScale.delete(e)
    Transform.getMutable(e).scale = s
  }
  return t
}
const current = (e: Entity, t: number) => token.get(e) === t

/** Move a piece: animated (tween) when we watched it happen, snapped when we're catching up. */
export function moveTo(e: Entity, from: Vector3, to: Vector3, seconds: number, animate: boolean, easing = EasingFunction.EF_EASEOUTQUAD) {
  cancelPath(e)
  Tween.deleteFrom(e)
  if (animate) {
    Tween.createOrReplace(e, { mode: Tween.Mode.Move({ start: from, end: to }), duration: seconds * 1000, easingFunction: easing })
  } else {
    Transform.getMutable(e).position = to
  }
}

/** Move and turn together (one tween). Snapped when not animated. */
export function moveTurn(e: Entity, from: Vector3, to: Vector3, fromRot: Quaternion, toRot: Quaternion, seconds: number, animate: boolean, easing = EasingFunction.EF_EASEOUTQUAD) {
  cancelPath(e)
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
  if (animate) {
    Tween.createOrReplace(e, {
      mode: Tween.Mode.MoveRotateScale({ position: { start: from, end: to }, rotation: { start: fromRot, end: toRot } }),
      duration: seconds * 1000,
      easingFunction: easing
    })
  } else {
    const t = Transform.getMutable(e)
    t.position = to
    t.rotation = toRot
  }
}

export function scaleTo(e: Entity, from: Vector3, to: Vector3, seconds: number, animate: boolean, easing = EasingFunction.EF_EASEOUTQUAD) {
  cancelPath(e)
  Tween.deleteFrom(e)
  if (animate) {
    Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: from, end: to }), duration: seconds * 1000, easingFunction: easing })
  } else {
    Transform.getMutable(e).scale = to
  }
}

/** Several straight legs, one plain Tween each (TweenSequence doesn't play on mobile, which would strand the piece
 *  part way). Watched live only: catching up, place the piece at the last point instead. */
export function path(e: Entity, points: Vector3[], seconds: number[], easing = EasingFunction.EF_EASEQUAD) {
  const t = cancelPath(e)
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
  const leg = (i: number) => {
    if (!current(e, t) || i >= points.length - 1) return
    const s = seconds[i] ?? 0.3
    Tween.createOrReplace(e, { mode: Tween.Mode.Move({ start: points[i], end: points[i + 1] }), duration: s * 1000, easingFunction: easing })
    after(s, () => leg(i + 1))
  }
  leg(0)
}

/** Watched live: the piece shrinks away where it is, then grows back in at `to` (for a long hop home that a slide
 *  would drag through the furniture). scale: the piece's normal scale. delay: seconds before it starts. */
export function tidyHome(e: Entity, to: { position: Vector3; rotation?: Quaternion }, scale: Vector3, delay = 0) {
  const t = cancelPath(e)
  const small = Vector3.scale(scale, POP_SMALL)
  const go = () => {
    if (!current(e, t)) return
    Tween.deleteFrom(e)
    TweenSequence.deleteFrom(e)
    restoreScale.set(e, scale)
    Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: scale, end: small }), duration: POP_OUT_SECONDS * 1000, easingFunction: EasingFunction.EF_EASEINBACK })
    after(POP_OUT_SECONDS, () => {
      if (!current(e, t)) return
      const tr = Transform.getMutable(e)
      tr.position = to.position
      if (to.rotation) tr.rotation = to.rotation
      Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: small, end: scale }), duration: POP_IN_SECONDS * 1000, easingFunction: EasingFunction.EF_EASEOUTBACK })
      after(POP_IN_SECONDS, () => {
        if (current(e, t)) restoreScale.delete(e)
      })
    })
  }
  if (delay > 0) after(delay, go)
  else go()
}

/** Show or hide a piece: grown in / shrunk away when watched live, a plain visibility flip otherwise. scale: its
 *  normal scale. Uses the piece's Tween, so don't call it while the piece is sliding somewhere. */
export function popVisible(e: Entity, visible: boolean, animate: boolean, scale: Vector3) {
  const t = cancelPath(e)
  const small = Vector3.scale(scale, POP_SMALL)
  if (!animate) {
    VisibilityComponent.createOrReplace(e, { visible })
    return
  }
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
  restoreScale.set(e, scale)
  if (visible) {
    Transform.getMutable(e).scale = small
    VisibilityComponent.createOrReplace(e, { visible: true })
    Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: small, end: scale }), duration: POP_IN_SECONDS * 1000, easingFunction: EasingFunction.EF_EASEOUTBACK })
    after(POP_IN_SECONDS, () => {
      if (current(e, t)) restoreScale.delete(e)
    })
  } else {
    Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: scale, end: small }), duration: POP_OUT_SECONDS * 1000, easingFunction: EasingFunction.EF_EASEINBACK })
    after(POP_OUT_SECONDS, () => {
      if (!current(e, t)) return
      VisibilityComponent.createOrReplace(e, { visible: false })
      Tween.deleteFrom(e)
      restoreScale.delete(e)
      Transform.getMutable(e).scale = scale
    })
  }
}
/** How long popVisible's grow-in takes (for anything that has to wait for it). */
export const POP_IN = POP_IN_SECONDS

// ---- Delayed one-shots (a burst when a tween lands). Client time; nothing here is synced. ----
const pending: { at: number; run: () => void }[] = []
let kitClock = 0
let ticking = false
/** Run something this many seconds from now (on this client). */
export function after(seconds: number, run: () => void) {
  if (!ticking) {
    ticking = true
    engine.addSystem((dt) => {
      kitClock += dt
      for (let i = pending.length - 1; i >= 0; i--) {
        if (kitClock < pending[i].at) continue
        const r = pending[i].run
        pending.splice(i, 1)
        r()
      }
    })
  }
  pending.push({ at: kitClock + seconds, run })
}

/** Stop any tween on a piece and put it at a pose. */
export function placeAt(e: Entity, position: Vector3, rotation?: Quaternion) {
  cancelPath(e)
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
  const t = Transform.getMutable(e)
  t.position = position
  if (rotation) t.rotation = rotation
}

/** Rock between two rotations (relative to `base`), forever. */
export function rockLoop(e: Entity, base: Quaternion, a: Quaternion, b: Quaternion, ms: number) {
  cancelPath(e)
  Tween.createOrReplace(e, {
    mode: Tween.Mode.Rotate({ start: Quaternion.multiply(base, a), end: Quaternion.multiply(base, b) }),
    duration: ms,
    easingFunction: EasingFunction.EF_EASESINE
  })
  TweenSequence.createOrReplace(e, { sequence: [], loop: TweenLoop.TL_YOYO })
}

/** Turn to a rotation: tweened when watched live, snapped when catching up. */
export function turnTo(e: Entity, from: Quaternion, to: Quaternion, seconds: number, animate: boolean, easing = EasingFunction.EF_EASEOUTQUAD) {
  cancelPath(e)
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
  if (animate) Tween.createOrReplace(e, { mode: Tween.Mode.Rotate({ start: from, end: to }), duration: seconds * 1000, easingFunction: easing })
  else Transform.getMutable(e).rotation = to
}

// ---- Press feedback: a quick squash (it worked) or a little shake (it didn't), driven by one system ----
// Written from a system, not a Tween, so it never replaces a tween a draw starts a moment later; and it gives way:
// if a tween starts on the piece, or something else writes the channel it animates, it stops at once (putting the
// channel back only if it was still its own write).
type Nudge = { kind: 'ok' | 'no'; t: number; scale: Vector3; rotation: Quaternion; wrote: Vector3 | Quaternion | null; tween: string }
const nudges = new Map<Entity, Nudge>()
let nudging = false
const tweenSig = (e: Entity) => JSON.stringify(Tween.getOrNull(e) ?? null)
const animating = (e: Entity) => {
  const st = TweenState.getOrNull(e)
  return (Tween.has(e) && (!st || st.state === 0)) || TweenSequence.has(e) // 0: TS_ACTIVE
}
const sameV = (a: Vector3, b: Vector3) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 1e-4
const sameQ = (a: Quaternion, b: Quaternion) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) + Math.abs(a.w - b.w) < 1e-4

/** A small confirmation (ok) or refusal (no) wiggle on a pressed piece. Returns false if it's busy animating. */
export function nudge(e: Entity, kind: 'ok' | 'no') {
  if (!Transform.has(e)) return false
  const running = nudges.get(e)
  if (!running && animating(e)) return false
  const tr = Transform.get(e)
  const base = running ? { scale: running.scale, rotation: running.rotation } : { scale: Vector3.clone(tr.scale), rotation: tr.rotation }
  if (running) stopNudge(e, running) // restart from rest
  nudges.set(e, { kind, t: 0, scale: base.scale, rotation: base.rotation, wrote: null, tween: tweenSig(e) })
  if (!nudging) {
    nudging = true
    engine.addSystem(nudgeSystem)
  }
  return true
}
function stopNudge(e: Entity, n: Nudge) {
  nudges.delete(e)
  const tr = Transform.getOrNull(e)
  if (!tr || !n.wrote) return
  if (n.kind === 'ok' && sameV(tr.scale, n.wrote as Vector3)) Transform.getMutable(e).scale = n.scale
  if (n.kind === 'no' && sameQ(tr.rotation, n.wrote as Quaternion)) Transform.getMutable(e).rotation = n.rotation
}
function nudgeSystem(dt: number) {
  for (const [e, n] of nudges) {
    const tr = Transform.getOrNull(e)
    if (!tr) {
      nudges.delete(e)
      continue
    }
    // someone else took over: a tween started, or a draw wrote the channel
    const theirs = n.wrote && (n.kind === 'ok' ? !sameV(tr.scale, n.wrote as Vector3) : !sameQ(tr.rotation, n.wrote as Quaternion))
    if (theirs) {
      nudges.delete(e)
      continue
    }
    if (tweenSig(e) !== n.tween) {
      stopNudge(e, n)
      continue
    }
    n.t += dt
    const dur = n.kind === 'ok' ? SQUASH.seconds : SHAKE.seconds
    const u = Math.min(1, n.t / dur)
    if (u >= 1) {
      stopNudge(e, n)
      continue
    }
    if (n.kind === 'ok') {
      const s = SQUASH.amount * Math.sin(u * Math.PI * 2) * (1 - u) // squash, then stretch, settling
      const sc = Vector3.create(n.scale.x * (1 + s * 0.6), n.scale.y * (1 - s), n.scale.z * (1 + s * 0.6))
      Transform.getMutable(e).scale = sc
      n.wrote = sc
    } else {
      const a = SHAKE.degrees * Math.sin(u * Math.PI * 2 * SHAKE.wobbles) * (1 - u)
      const r = Quaternion.multiply(n.rotation, Quaternion.fromEulerDegrees(0, a, a * 0.3))
      Transform.getMutable(e).rotation = r
      n.wrote = r
    }
  }
}

// ---- Beacons over the nearest next steps ----
type Beacon = { root: Entity; parts: Entity[]; prop: string }
const beacons: Beacon[] = []
/** candidates: props whose press is the next step of a chain that's on; allowed: whether beacons may show now. */
export function setupBeacons(candidates: () => string[], allowed: () => boolean) {
  if (!BEACONS) return
  const material = {
    albedoColor: Color4.create(BEACON_COLOUR.r, BEACON_COLOUR.g, BEACON_COLOUR.b, 1),
    emissiveColor: BEACON_COLOUR,
    emissiveIntensity: BEACON_GLOW,
    castShadows: false
  }
  for (let i = 0; i < BEACON_COUNT; i++) {
    const root = engine.addEntity()
    Transform.create(root, { position: Vector3.create(8, -30, 8) })
    VisibilityComponent.create(root, { visible: false })
    // an arrow pointing down: a cone head and a short shaft above it (no colliders: nothing to bump or block clicks)
    const head = engine.addEntity()
    Transform.create(head, { parent: root, scale: Vector3.create(BEACON_SIZE / 2, BEACON_SIZE, BEACON_SIZE / 2) })
    MeshRenderer.setCylinder(head, 0, 1)
    Material.setPbrMaterial(head, material)
    const shaft = engine.addEntity()
    Transform.create(shaft, {
      parent: root,
      position: Vector3.create(0, BEACON_SIZE * 0.95, 0),
      scale: Vector3.create(BEACON_SIZE * 0.18, BEACON_SIZE * 0.9, BEACON_SIZE * 0.18)
    })
    MeshRenderer.setCylinder(shaft, 1, 1)
    Material.setPbrMaterial(shaft, material)
    VisibilityComponent.create(head, { visible: true })
    VisibilityComponent.create(shaft, { visible: true })
    beacons.push({ root, parts: [head, shaft], prop: '' })
  }
  const setVisible = (b: Beacon, visible: boolean) => {
    VisibilityComponent.createOrReplace(b.root, { visible })
    // children don't inherit visibility in every explorer: set them too
    for (const e of b.parts) VisibilityComponent.createOrReplace(e, { visible })
  }
  let wait = 0
  engine.addSystem((dt) => {
    wait -= dt
    if (wait > 0) return
    wait = BEACON_EVERY
    const me = Transform.getOrNull(engine.PlayerEntity)?.position
    let want: { prop: string; at: Vector3 }[] = []
    if (me && allowed()) {
      for (const prop of candidates()) {
        const e = find(prop)
        const at = e ? worldOf(e) : null
        if (!at) continue
        const d = Vector3.distance(me, at)
        if (d < BEACON_HIDE_WITHIN) continue
        want.push({ prop, at })
      }
      want.sort((a, b) => Vector3.distance(me, a.at) - Vector3.distance(me, b.at))
      want = want.slice(0, BEACON_COUNT)
    }
    // keep beacons already on a wanted prop; free the rest, then hand out the remaining props
    const wanted = new Set(want.map((w) => w.prop))
    for (const b of beacons) {
      if (b.prop && !wanted.has(b.prop)) {
        b.prop = ''
        Tween.deleteFrom(b.root)
        TweenSequence.deleteFrom(b.root)
        setVisible(b, false)
      }
    }
    for (const w of want) {
      if (beacons.some((b) => b.prop === w.prop)) continue
      const b = beacons.find((x) => !x.prop)
      if (!b) break
      b.prop = w.prop
      const low = Vector3.add(w.at, Vector3.create(0, BEACON_LIFT, 0))
      const high = Vector3.add(low, Vector3.create(0, BEACON_BOB, 0))
      Transform.getMutable(b.root).position = low
      Tween.createOrReplace(b.root, { mode: Tween.Mode.Move({ start: low, end: high }), duration: BEACON_BOB_MS, easingFunction: EasingFunction.EF_EASESINE })
      TweenSequence.createOrReplace(b.root, { sequence: [], loop: TweenLoop.TL_YOYO })
      setVisible(b, true)
    }
  })
}
