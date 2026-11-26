// Lure visuals: what each lure looks like while it's going (ringing, or while he's on his way). Glow and
// hover text are done by ../traps.ts. Everything loops on Tweens, so it costs nothing per frame and every client
// (late joiners too) shows it from the synced step alone.
// Pieces (found by name): "Countertop Blender" + "Blender Jug Lid"; "Kitchen Radio" + "Radio Dial"; "Service Bell";
// "Order Ticket 1".."Order Ticket 3" (the last two are still being modelled: until they exist the lure is off).
import { Entity, Transform, Tween, TweenSequence, TweenLoop, EasingFunction, GltfContainer, ColliderLayer } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { ORDER_TICKETS } from './lures'
import type { ChainView } from './types'
import { ChainDraw, find, log, settle, cancelPath } from './draw-kit'

const going = (v: ChainView) => v.step === 'ringing' || v.step === 'answering'

type Home = { e: Entity; position: Vector3; rotation: Quaternion }
const homeOf = (e: Entity): Home => ({ e, position: Vector3.clone(Transform.get(e).position), rotation: Transform.get(e).rotation })
/** Back to rest. live (it may have been looping a moment ago): the loop is superseded by a short settle tween that
 *  ends at home (draw-kit settle); catching up it just snaps. A rock / bounce started after it cancels it. */
function rest(h: Home, live = false) {
  if (live) return settle(h.e, { position: h.position, rotation: h.rotation })
  cancelPath(h.e)
  Tween.deleteFrom(h.e)
  TweenSequence.deleteFrom(h.e)
  const t = Transform.getMutable(h.e)
  t.position = h.position
  t.rotation = h.rotation
}
/** Back and forth between two rotations (relative to home), forever. */
function rock(h: Home, a: Quaternion, b: Quaternion, ms: number) {
  cancelPath(h.e) // a settle still finishing must not delete this
  Tween.createOrReplace(h.e, {
    mode: Tween.Mode.Rotate({ start: Quaternion.multiply(h.rotation, a), end: Quaternion.multiply(h.rotation, b) }),
    duration: ms,
    easingFunction: EasingFunction.EF_EASESINE
  })
  TweenSequence.createOrReplace(h.e, { sequence: [], loop: TweenLoop.TL_YOYO })
}
/** Up and down from home, forever. */
function bounce(h: Home, height: number, ms: number) {
  cancelPath(h.e)
  Tween.createOrReplace(h.e, {
    mode: Tween.Mode.Move({ start: h.position, end: Vector3.add(h.position, Vector3.create(0, height, 0)) }),
    duration: ms,
    easingFunction: EasingFunction.EF_EASEOUTQUAD
  })
  TweenSequence.createOrReplace(h.e, { sequence: [], loop: TweenLoop.TL_YOYO })
}
const tilt = (x: number, y: number, z: number) => Quaternion.fromEulerDegrees(x, y, z)

/** A lure's visuals: set up from its pieces, then switched on and off from the step. */
function onOff(pieces: () => Home[] | null, on: (h: Home[]) => void, name: string): ChainDraw {
  let homes: Home[] = []
  let shown: boolean | null = null
  return {
    setup() {
      const h = pieces()
      if (!h) return false
      homes = h
      return true
    },
    draw(v, live) {
      const now = going(v)
      if (now === shown) return
      shown = now
      homes.forEach((h) => rest(h, live))
      if (now) on(homes)
      log(`${name}: ${v.step}${live ? '' : ' (caught up)'}`)
    }
  }
}

const all = (names: string[]) => {
  const es = names.map((n) => find(n))
  return es.some((e) => !e) ? null : (es as Entity[]).map(homeOf)
}

// Countertop Blender: the body jitters on its feet and the jug lid bounces on top.
export const blenderDraw = onOff(
  () => all(['Countertop Blender', 'Blender Jug Lid']),
  ([body, lid]) => {
    rock(body, tilt(-1.2, -2, 1.2), tilt(1.2, 2, -1.2), 60)
    bounce(lid, 0.7, 110)
  },
  'blender'
)

// Kitchen Radio: on static (between stations, ./lures.ts) the dial hunts back and forth and the set buzzes.
export const radioDraw = onOff(
  () => all(['Kitchen Radio', 'Radio Dial']),
  ([body, dial]) => {
    rock(body, tilt(0, 0, -1.5), tilt(0, 0, 1.5), 70)
    rock(dial, tilt(0, 0, 20), tilt(0, 0, 110), 650)
  },
  'radio'
)

// Service Bell: it rocks and hops as if it's just been struck.
export const bellDraw = onOff(
  () => all(['Service Bell']),
  ([b]) => rock(b, tilt(-6, 0, 4), tilt(6, 0, -4), 90),
  'bell'
)

// Order Tickets (no glow children): while they're ready they sway gently on the rail (the "press me" cue); the
// pinned one flutters hard while it's going; they hang still while he's wary of them. Their models come with no
// collider, so each gets one on the pointer layer here, or they couldn't be pressed at all.
let ticketHomes: Home[] = []
let ticketShown = ''
export const ticketsDraw: ChainDraw = {
  setup() {
    const h = all(ORDER_TICKETS)
    if (!h) return false
    ticketHomes = h
    for (const t of h) {
      const g = GltfContainer.getMutableOrNull(t.e)
      if (g) g.visibleMeshesCollisionMask = ColliderLayer.CL_POINTER
    }
    return true
  },
  draw(v, live) {
    const which = going(v) ? v.flags - 1 : -1
    const look = `${v.step}:${which}`
    if (look === ticketShown) return
    ticketShown = look
    ticketHomes.forEach((h, i) => {
      rest(h, live)
      if (i === which) rock(h, tilt(-10, 0, -5), tilt(10, 0, 5), 150)
      else if (v.step === 'idle') rock(h, tilt(-3, 0, 0), tilt(3, 0, 0), 900 + i * 130)
    })
    log(`tickets: ${v.step}${which >= 0 ? ` (ticket ${which + 1})` : ''}${live ? '' : ' (caught up)'}`)
  }
}

export const LURE_DRAWS: Record<string, ChainDraw> = { blender: blenderDraw, radio: radioDraw, bell: bellDraw, tickets: ticketsDraw }
