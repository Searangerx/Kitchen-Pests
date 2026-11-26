// "You're on the right track" (2026-11-25 playtest follow-up: help players link a trap's steps without telling them).
// Whenever a trap's list of done steps grows (ChainDef.hints lines with done, the same ones the tracker shows), every
// client gets, for that trap:
//   - a chime that rises a note with each step (ui_trap_armed, pitched along a major arpeggio)
//   - a short trail of orbs in the trap's colour from the prop that was just used to the prop(s) that would work next,
//     if there are any (a step that waits on the chef, like the soup being tasted, has none: nothing to point at)
//   - onStepLanded: ./ui.tsx shows "<TRAP>: <the step>" in the trap's colour, so co-op players see each other's progress
// Live changes only (not what was there on arrival), during the fight only.
import { engine, Entity, Transform, MeshRenderer, Material, VisibilityComponent } from '@dcl/sdk/ecs'
import { Vector3, Color3, Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { ChainState, ChefState } from './chef/shared'
import { CHAINS, nextPress, fillLeft } from './chains'
import type { ChainDef, ChainView } from './chains/types'
import { find, worldOf, moveTo, after } from './chains/draw-kit'
import { burst } from './fx'
import { sfx } from './sfx'
import { intro } from './intro'

const NOTES = [1, 1.26, 1.5, 2, 2.52] // root, major third, fifth, octave, octave + third
const CHIME = { volume: 0.55 }
// The trail: ORBS orbs one after another, each a glowing ball arcing from the used prop up and over to the next one.
const TRAIL = { orbs: 4, stagger: 0.09, seconds: 1.1, rise: 4, size: 0.7, shrink: 0.75, glow: 4, maxTargets: 2, lift: 1.2 }

let me = ''
const myAddress = () => {
  if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
  return me
}

let landed: (def: ChainDef, step: string) => void = () => {}
/** ./ui.tsx: a trap's step just landed (step: the tracker's line for it). */
export function onStepLanded(show: (def: ChainDef, step: string) => void) {
  landed = show
}

function inFight() {
  for (const [, st] of engine.getEntitiesWith(ChefState)) return st.phase === 'fight' && !intro.active
  return false
}

// A small pool of orbs, reused (no entity churn)
const pool: Entity[] = []
const busy = new Set<Entity>()
function orb(colour: [number, number, number]): Entity {
  let e = pool.find((o) => !busy.has(o))
  if (!e) {
    e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(8, -40, 8) })
    MeshRenderer.setSphere(e)
    pool.push(e)
  }
  busy.add(e)
  Material.setPbrMaterial(e, {
    albedoColor: Color4.create(colour[0], colour[1], colour[2], 1),
    emissiveColor: Color3.create(colour[0], colour[1], colour[2]),
    emissiveIntensity: TRAIL.glow,
    castShadows: false
  })
  VisibilityComponent.createOrReplace(e, { visible: true })
  return e
}
function free(e: Entity) {
  VisibilityComponent.createOrReplace(e, { visible: false })
  Transform.getMutable(e).position = Vector3.create(8, -40, 8)
  busy.delete(e)
}

function trail(from: Vector3, to: Vector3, colour: [number, number, number]) {
  const a = Vector3.create(from.x, from.y + TRAIL.lift, from.z)
  const b = Vector3.create(to.x, to.y + TRAIL.lift, to.z)
  const top = Vector3.create((a.x + b.x) / 2, Math.max(a.y, b.y) + TRAIL.rise, (a.z + b.z) / 2)
  const half = TRAIL.seconds / 2
  for (let i = 0; i < TRAIL.orbs; i++) {
    after(i * TRAIL.stagger, () => {
      const e = orb(colour)
      const s = TRAIL.size * Math.pow(TRAIL.shrink, i)
      const t = Transform.getMutable(e)
      t.position = a
      t.scale = Vector3.create(s, s, s)
      moveTo(e, a, top, half, true)
      after(half, () => moveTo(e, top, b, half, true))
      after(TRAIL.seconds, () => {
        if (i === 0) burst('sparkle', b, 0.5)
        free(e)
      })
    })
  }
}

/** Props of this chain that would do something if pressed now, as the local player sees it. */
function nextProps(def: ChainDef, v: ChainView, viewOf: (id: string) => ChainView | undefined) {
  return def.props.filter((p) => !!nextPress(def, p, v, viewOf, myAddress()))
}

export function setupTrapProgress() {
  const seen = new Map<string, { seq: number; done: number; next: string[] }>()
  const views = new Map<string, ChainView>()
  const viewOf = (id: string) => views.get(id)
  engine.addSystem(() => {
    for (const [, s] of engine.getEntitiesWith(ChainState)) {
      const def = CHAINS.find((d) => d.id === s.id)
      if (!def) continue
      const v: ChainView = { step: s.step, flags: s.flags, mess: s.mess, wise: s.wise, off: s.off, holder: s.holder }
      views.set(def.id, v)
      const was = seen.get(def.id)
      if (was && was.seq === s.seq) continue
      const doneLines = v.off || v.wise ? [] : def.hints(v, viewOf, myAddress()).filter((l) => l.done)
      const next = v.off ? [] : nextProps(def, v, viewOf)
      seen.set(def.id, { seq: s.seq, done: doneLines.length, next })
      // a fresh (lower) seq is a server restart, not progress; the first sight is what was there when we arrived
      if (!was || s.seq < was.seq || doneLines.length <= was.done || !inFight()) continue
      const n = doneLines.length
      sfx('ui_trap_armed', undefined, { volume: CHIME.volume, pitch: NOTES[Math.min(n - 1, NOTES.length - 1)] })
      landed(def, fillLeft(doneLines[n - 1].text)) // a countdown in the line reads '...' here
      // the trail: from what was used (the props that were "next" before and aren't now) to what's next now
      const used = was.next.filter((p) => !next.includes(p))
      const fromProp = used[0] ?? was.next[0]
      const fromE = fromProp ? find(fromProp) : null
      const from = fromE ? worldOf(fromE) : null
      if (!from) continue
      const targets = next
        .map((p) => {
          const e = find(p)
          return e ? worldOf(e) : null
        })
        .filter((p): p is Vector3 => !!p)
        .sort((p, q) => Vector3.distance(p, from) - Vector3.distance(q, from))
        .slice(0, TRAIL.maxTargets)
      for (const to of targets) trail(from, to, def.colour)
    }
  })
}
