// Pantry Avalanche visuals (moved out of ../traps.ts; flour tin added in the rework): the flour tin
// tipped (lid off, level down, a pile on the table) and refilled, cans pushed to the shelf edge (and pushed back by
// him), the flour hoisted up top, and the fall. Glow and hover text are done by ../traps.ts. A pure function of the
// chain's view; the tweens and puffs play only on live changes.
// Pieces (found by name): "Rack Can 1".."Rack Can 4" (top shelf), "Flour Sack" (bottom shelf), "Flour Tin" (prep
// table), "Flour Tin Flour" (its level disc), "Flour Tin Lid", "Flour Pile" (hidden on the table beside the tin).
import { Entity, Transform, Tween, TweenSequence, EasingFunction, VisibilityComponent } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { PANTRY_CANS, FLOUR_UP, FLOUR_TIN, PANTRY } from './pantry'
import { ChainDraw, find, log, cancelPath, path, tidyHome, TIDY_SECONDS, rockLoop, after } from './draw-kit'
import { burst } from '../fx'

const CAN_EDGE_X = 10.6 // the top shelf's front edge is at x 11.6
const CAN_PUSH_SECONDS = 0.5
const FLOUR_TOP = Vector3.create(7.5, 28.8, 64.5) // beside the cans, right above where he stops
const FLOUR_HOIST_SECONDS = 1.2
// The hoist goes out from the shelf, up past the shelves and in on top, instead of straight through them.
const HOIST_OUT_X = 14 // metres: clear of the racks' front edge (x 11.6)
const HOIST_CLEAR = 1.5 // metres above the top shelf before it comes in
const HOIST_LEGS = [0.25, 0.5, 0.25] // fractions of FLOUR_HOIST_SECONDS
// Falling cans tumble: degrees turned on each leg of the fall (off the edge, onto his head, down to the floor).
const CAN_SPIN = [140, 160, 220]
const SACK_SPIN = [60, 70, 90]
// Back home after the fall: each can (then the sack) shrinks away on the floor and grows back on the shelf.
const TIDY_STAGGER = 0.1
// The fall: off the edge, over his head (he stands at x 20, z 60, ~28 m tall), bonk, then onto the floor.
const CHEF_HEAD = Vector3.create(19, 27, 60)
const CAN_LANDINGS = [Vector3.create(24, 0.2, 54), Vector3.create(26, 0.2, 59), Vector3.create(23, 0.2, 64), Vector3.create(27, 0.2, 66)]
const FLOUR_LANDING = Vector3.create(15, 0.2, 63)
// The flour tin (all measured from the pieces as placed in the Creator Hub)
const TIN_LEVEL_DROP = 3.4 // metres the flour level disc sinks when the tin is emptied (it sits 4.05 above the tin)
const LID_OFF = Vector3.create(3.6, 0, 1.5) // from the tin: where the lid lands on the table beside it
const LID_OFF_ROTATION = Quaternion.fromEulerDegrees(0, 35, 8)
const LID_HOP = 3 // metres the lid pops up before it lands
const TIP_SECONDS = 0.9 // the level sinking and the pile growing
const TIN_WOBBLE = 14 // degrees the tin rocks as it's tipped
const PILE_FROM = 0.05 // the pile grows from this scale
const PILE_GONE = 0.01 // and shrinks to this as he refills (hidden outright for late joiners)

let cans: Entity[] = []
let flour: Entity
let canHome: Vector3[] = []
let canRot: Quaternion[] = []
let canScale: Vector3[] = []
let flourRot = Quaternion.Identity()
let flourScale = Vector3.One()
let canEdge: Vector3[] = []
let flourHome = Vector3.Zero()
let tin: Entity | null = null
let level: Entity | null = null
let lid: Entity | null = null
let pile: Entity | null = null
let tinHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let levelHome = Vector3.Zero()
let lidHome = { position: Vector3.Zero(), rotation: Quaternion.Identity() }
let pileHome = { position: Vector3.Zero(), scale: Vector3.One() }
let shown = { step: 'full', flags: 0 }
// Armed tell (2026-11-25): a can pushed to the edge teeters there, so the set-up reads from across the room.
// (TweenSequence loops don't play on mobile: there it just leans once.)
const TEETER = { degrees: 4, ms: 650 }
const teeter = (c: Entity, home: Quaternion) =>
  rockLoop(c, home, Quaternion.fromEulerDegrees(0, 0, -TEETER.degrees), Quaternion.fromEulerDegrees(0, 0, TEETER.degrees), TEETER.ms)

const stop = (e: Entity) => {
  cancelPath(e)
  Tween.deleteFrom(e)
  TweenSequence.deleteFrom(e)
}
const place = (e: Entity, to: Vector3) => {
  stop(e)
  Transform.getMutable(e).position = to
}
const slide = (e: Entity, from: Vector3, to: Vector3, seconds: number) => {
  cancelPath(e)
  TweenSequence.deleteFrom(e)
  Tween.createOrReplace(e, { mode: Tween.Mode.Move({ start: from, end: to }), duration: seconds * 1000, easingFunction: EasingFunction.EF_EASEOUTQUAD })
}
/** Where a falling piece ends up turned: its home rotation spun by each leg's turn about a tilted axis (i picks the
 *  axis), so live viewers and late joiners see the same thing lying on the floor. */
function spun(home: Quaternion, spins: number[], i: number, legs = spins.length) {
  let q = home
  for (let k = 0; k < legs; k++) q = Quaternion.multiply(q, Quaternion.fromEulerDegrees(spins[k] * (i % 2 ? 1 : -1), spins[k] * 0.3 * (i - 1.5), spins[k] * 0.5))
  return q
}
/** Off the shelf edge, over and onto his head, then bounce down to the floor, tumbling end over end. */
const tumble = (e: Entity, from: Vector3, land: Vector3, delay: number, home: Quaternion, spins: number[], i: number) => {
  cancelPath(e)
  const over = Vector3.create((from.x + CHEF_HEAD.x) / 2, from.y + 4, (from.z + CHEF_HEAD.z) / 2)
  const head = Vector3.create(CHEF_HEAD.x, CHEF_HEAD.y, CHEF_HEAD.z + (from.z - CHEF_HEAD.z) * 0.3)
  const r = [0, 1, 2, 3].map((k) => spun(home, spins, i, k))
  const leg = (a: Vector3, b: Vector3, k: number, ms: number, easing: EasingFunction) => ({
    mode: Tween.Mode.MoveRotateScale({ position: { start: a, end: b }, rotation: { start: r[k], end: r[k + 1] } }),
    duration: ms,
    easingFunction: easing
  })
  Transform.getMutable(e).rotation = home
  Tween.createOrReplace(e, { mode: Tween.Mode.Move({ start: from, end: from }), duration: delay * 1000, easingFunction: EasingFunction.EF_LINEAR })
  TweenSequence.createOrReplace(e, {
    sequence: [
      leg(from, over, 0, 300, EasingFunction.EF_EASEOUTQUAD),
      leg(over, head, 1, 250, EasingFunction.EF_EASEINQUAD),
      leg(head, land, 2, 600, EasingFunction.EF_EASEOUTBOUNCE)
    ]
  })
}

/** The tin as it should look, snapped (late joiners, resets). */
function snapTin(empty: boolean) {
  if (!tin || !level || !lid || !pile) return
  stop(tin)
  Transform.getMutable(tin).rotation = tinHome.rotation
  place(level, empty ? Vector3.add(levelHome, Vector3.create(0, -TIN_LEVEL_DROP, 0)) : levelHome)
  stop(lid)
  const l = Transform.getMutable(lid)
  l.position = empty ? lidOffAt() : lidHome.position
  l.rotation = empty ? LID_OFF_ROTATION : lidHome.rotation
  stop(pile)
  Transform.getMutable(pile).scale = pileHome.scale
  VisibilityComponent.createOrReplace(pile, { visible: empty })
}
const lidOffAt = () => Vector3.create(tinHome.position.x + LID_OFF.x, tinHome.position.y + LID_OFF.y, tinHome.position.z + LID_OFF.z)

/** Watched live: the tin rocks, the lid pops off onto the table, the level sinks and the pile grows. */
function tipTin() {
  if (!tin || !level || !lid || !pile) return
  const r = tinHome.rotation
  Tween.createOrReplace(tin, {
    mode: Tween.Mode.Rotate({ start: r, end: Quaternion.multiply(r, Quaternion.fromEulerDegrees(0, 0, TIN_WOBBLE)) }),
    duration: 180,
    easingFunction: EasingFunction.EF_EASEOUTQUAD
  })
  TweenSequence.createOrReplace(tin, {
    sequence: [
      { mode: Tween.Mode.Rotate({ start: Quaternion.multiply(r, Quaternion.fromEulerDegrees(0, 0, TIN_WOBBLE)), end: Quaternion.multiply(r, Quaternion.fromEulerDegrees(0, 0, -TIN_WOBBLE / 2)) }), duration: 220, easingFunction: EasingFunction.EF_EASESINE },
      { mode: Tween.Mode.Rotate({ start: Quaternion.multiply(r, Quaternion.fromEulerDegrees(0, 0, -TIN_WOBBLE / 2)), end: r }), duration: 260, easingFunction: EasingFunction.EF_EASEOUTBACK }
    ]
  })
  const lidUp = Vector3.add(lidHome.position, Vector3.create(LID_OFF.x / 2, LID_HOP, LID_OFF.z / 2))
  Tween.createOrReplace(lid, { mode: Tween.Mode.Move({ start: lidHome.position, end: lidUp }), duration: 220, easingFunction: EasingFunction.EF_EASEOUTQUAD })
  TweenSequence.createOrReplace(lid, {
    sequence: [{ mode: Tween.Mode.Move({ start: lidUp, end: lidOffAt() }), duration: 380, easingFunction: EasingFunction.EF_EASEOUTBOUNCE }]
  })
  Transform.getMutable(lid).rotation = LID_OFF_ROTATION
  slide(level, levelHome, Vector3.add(levelHome, Vector3.create(0, -TIN_LEVEL_DROP, 0)), TIP_SECONDS)
  stop(pile)
  VisibilityComponent.createOrReplace(pile, { visible: true })
  Tween.createOrReplace(pile, {
    mode: Tween.Mode.Scale({ start: Vector3.scale(pileHome.scale, PILE_FROM), end: pileHome.scale }),
    duration: TIP_SECONDS * 1000,
    easingFunction: EasingFunction.EF_EASEOUTQUAD
  })
  burst('flour', Vector3.add(pileHome.position, Vector3.create(0, 1, 0)), 0.5)
}

/** Watched live: he pours the flour back in, the pile's swept away, the lid goes back on (seconds: how long; the
 *  reset after the fall uses TIDY_SECONDS). */
function refillTin(seconds = PANTRY.refillSeconds) {
  if (!tin || !level || !lid || !pile) return
  stop(tin)
  Transform.getMutable(tin).rotation = tinHome.rotation
  slide(level, Vector3.add(levelHome, Vector3.create(0, -TIN_LEVEL_DROP, 0)), levelHome, seconds)
  stop(lid)
  Tween.createOrReplace(lid, {
    mode: Tween.Mode.MoveRotateScale({ position: { start: lidOffAt(), end: lidHome.position }, rotation: { start: LID_OFF_ROTATION, end: lidHome.rotation } }),
    duration: seconds * 1000,
    easingFunction: EasingFunction.EF_EASEQUAD
  })
  stop(pile)
  Tween.createOrReplace(pile, {
    mode: Tween.Mode.Scale({ start: pileHome.scale, end: Vector3.scale(pileHome.scale, PILE_GONE) }),
    duration: seconds * 1000,
    easingFunction: EasingFunction.EF_EASEINQUAD
  })
  burst('flour', Vector3.add(levelHome, Vector3.create(0, 1, 0)), 0.3)
}

/** Watched live: the sack goes out from its shelf, up past the shelves and in on top (not straight through them). */
function hoist() {
  const out = Vector3.create(HOIST_OUT_X, flourHome.y + 0.5, flourHome.z)
  const up = Vector3.create(HOIST_OUT_X, FLOUR_TOP.y + HOIST_CLEAR, FLOUR_TOP.z)
  path(flour, [flourHome, out, up, FLOUR_TOP], HOIST_LEGS.map((f) => f * FLOUR_HOIST_SECONDS), EasingFunction.EF_EASEQUAD)
}

export const pantryDraw: ChainDraw = {
  setup() {
    const found = PANTRY_CANS.map((n) => find(n))
    const f = find('Flour Sack')
    if (!f || found.some((c) => !c)) return false
    cans = found as Entity[]
    flour = f
    canHome = cans.map((c) => Vector3.clone(Transform.get(c).position))
    canRot = cans.map((c) => Transform.get(c).rotation)
    canScale = cans.map((c) => Vector3.clone(Transform.get(c).scale))
    flourRot = Transform.get(f).rotation
    flourScale = Vector3.clone(Transform.get(f).scale)
    canEdge = canHome.map((h) => Vector3.create(CAN_EDGE_X, h.y, h.z))
    flourHome = Vector3.clone(Transform.get(flour).position)
    // the tin's pieces: without them the tin just doesn't animate (the chain still runs)
    tin = find(FLOUR_TIN)
    level = find('Flour Tin Flour')
    lid = find('Flour Tin Lid')
    pile = find('Flour Pile')
    if (tin && level && lid && pile) {
      tinHome = { position: Vector3.clone(Transform.get(tin).position), rotation: Transform.get(tin).rotation }
      levelHome = Vector3.clone(Transform.get(level).position)
      lidHome = { position: Vector3.clone(Transform.get(lid).position), rotation: Transform.get(lid).rotation }
      const p = Transform.get(pile)
      pileHome = { position: Vector3.clone(p.position), scale: Vector3.clone(p.scale) }
    } else log('pantry: flour tin pieces missing, the tin will not animate')
    return true
  },

  draw(v, live) {
    const was = shown
    shown = { step: v.step, flags: v.flags }
    const flourUp = (v.flags & FLOUR_UP) !== 0
    // the tin
    const empty = v.step !== 'full'
    const wasEmpty = was.step !== 'full'
    if (live && empty && !wasEmpty) tipTin()
    else if (live && !empty && wasEmpty && was.step === 'refilling') refillTin()
    else if (live && !empty && wasEmpty) refillTin(TIDY_SECONDS) // the reset after the fall
    else if (!live || empty !== wasEmpty) snapTin(empty)
    // the shelf
    if (v.step === 'fallen') {
      if (live && was.step !== 'fallen') {
        cans.forEach((c, i) => tumble(c, canEdge[i], CAN_LANDINGS[i], i * 0.12, canRot[i], CAN_SPIN, i))
        tumble(flour, FLOUR_TOP, FLOUR_LANDING, 0.3, flourRot, SACK_SPIN, 1)
      } else {
        cans.forEach((c, i) => {
          place(c, CAN_LANDINGS[i])
          Transform.getMutable(c).rotation = spun(canRot[i], CAN_SPIN, i)
        })
        place(flour, FLOUR_LANDING)
        Transform.getMutable(flour).rotation = spun(flourRot, SACK_SPIN, 1)
      }
    } else {
      const fromFall = was.step === 'fallen' // back from the floor: everything goes home (tidied when watched live)
      const wasUp = !fromFall && (was.flags & FLOUR_UP) !== 0
      cans.forEach((c, i) => {
        const pushed = (v.flags & (1 << i)) !== 0
        const wasPushed = !fromFall && (was.flags & (1 << i)) !== 0
        if (live && fromFall) tidyHome(c, { position: pushed ? canEdge[i] : canHome[i], rotation: canRot[i] }, canScale[i], i * TIDY_STAGGER)
        else if (live && !fromFall && pushed && !wasPushed) {
          slide(c, canHome[i], canEdge[i], CAN_PUSH_SECONDS)
          after(CAN_PUSH_SECONDS, () => {
            if ((shown.flags & (1 << i)) !== 0 && shown.step !== 'fallen') teeter(c, canRot[i])
          })
        }
        else if (live && !pushed && wasPushed) slide(c, canEdge[i], canHome[i], CAN_PUSH_SECONDS * 2) // he pushes it back
        else if (!live || fromFall || pushed !== wasPushed) {
          place(c, pushed ? canEdge[i] : canHome[i])
          Transform.getMutable(c).rotation = canRot[i]
          if (pushed) teeter(c, canRot[i])
        }
        if (live && fromFall && pushed) after(cans.length * TIDY_STAGGER + 1, () => {
          if ((shown.flags & (1 << i)) !== 0 && shown.step !== 'fallen') teeter(c, canRot[i])
        })
      })
      if (live && fromFall) tidyHome(flour, { position: flourUp ? FLOUR_TOP : flourHome, rotation: flourRot }, flourScale, cans.length * TIDY_STAGGER)
      else if (live && flourUp && !wasUp) hoist()
      else if (!live || fromFall || flourUp !== wasUp) {
        place(flour, flourUp ? FLOUR_TOP : flourHome)
        Transform.getMutable(flour).rotation = flourRot
      }
    }
    log(`pantry: ${v.step} flags ${v.flags.toString(2)}${v.mess ? ` (mess ${v.mess})` : ''}${live ? '' : ' (caught up)'}`)
  }
}
