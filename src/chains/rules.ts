// The generic chain rules, run by the Multiplayer Server (../traps-server.ts wraps this with the synced
// entities). Plain code, no engine imports, so the simulation runs exactly this.
// A press on a chain prop: a right-order press advances (and clears any mess, unless it says otherwise); one matching
// `wrong` leaves a mess (and may set bits); anything else is ignored. Timers move steps on; a re-arm timer is skipped
// once he's wise to the chain. Flag timers clear bits that have been set long enough. A re-arm keeps ChainDef.keep.
// A fix: the moment his hand is on it (the start of his fix act) the mess is cleared (Mess.reset, or a re-arm), and
// the chain ignores presses for the rest of the act; a press before that still beats him to it. After a fix he won't
// notice that chain's mess again for RENOTICE_SECONDS (so re-pressing the knob can't pin him at the range).
// Chores are noticed the same way as messes (never for a chain he's wise to: its after-hit mess is a ChainDef.tidy
// errand instead, which the brain starts without needing to see it). Hazards (never once he's wise to the chain): stepIn() reports the chains whose hazard he has just walked into
// (he moved from outside its current edge to inside it: water spreading under him while he stands still is no slip).
// Wise chains that another chain goes through (ChainDef.servesWhenWise: the Hot Burner's soup for the Walk-in) keep
// their listed presses and their re-arm timers while that chain is still on and not wise.
// Hand-carried props (ChainDef.carry): a `take` press makes the presser the chain's holder, a `by: 'holder'`
// press (theirs alone) puts the prop down where it's used. Carried too long, or its carrier caught or gone (drop /
// dropBy, called by ../traps-server.ts), it goes home: the holder is cleared and nothing else changes. A re-arm keeps
// the holder (the tap he turns off is nothing to do with the plug in a player's hands); a new fight clears it.
// The trap set: setTrapSet() switches chains off for a fight (fresh and inert: presses refused, no timers, no stops,
// chores, summons or hazards, and nothing an errand tries to change on them sticks); resetAll() turns them all back on.
import { angleDiff, yawDegrees } from '../chef/nav'
import { freshView, nextPress, servesNow, chainLive } from './index'
import type { ChainDef, ChainView, Chore, Mess } from './types'
import type { Spot } from '../chef/errands'

export type PressResult = 'right' | 'wrong' | 'wise' | 'ignored' | 'off'
export const RENOTICE_SECONDS = 10
export type Seen = { id: string; mess: Mess; chore?: undefined } | { id: string; chore: Chore; mess?: undefined }

export function createChainRules(
  defs: ChainDef[],
  k: { wiseUp: boolean; onChange(id: string, v: ChainView): void; log(msg: string): void }
) {
  let clock = 0
  type Live = { def: ChainDef; v: ChainView; age: number; hold: number; fixedAt: number; flagAge: number[]; last: Spot | null; held: number }
  const live = new Map<string, Live>()
  const fresh = (def: ChainDef): Live => ({ def, v: freshView(def), age: 0, hold: 0, fixedAt: -Infinity, flagAge: (def.flagTimers ?? []).map(() => 0), last: null, held: 0 })
  for (const def of defs) live.set(def.id, fresh(def))
  const chain = (id: string) => {
    const c = live.get(id)
    if (!c) throw new Error(`no chain "${id}"`)
    return c
  }
  const viewOf = (id: string) => live.get(id)?.v
  const serving = (c: Live) => servesNow(c.def, c.v, viewOf)

  function set(id: string, patch: Partial<ChainView>, why: string) {
    const c = chain(id)
    if (c.v.off && patch.off === undefined) {
      k.log(`${id} is off this fight: ignored (${why})`)
      return
    }
    const v = { ...c.v, ...patch }
    if (v.step !== c.v.step) c.age = 0
    if ((v.holder ?? '') !== (c.v.holder ?? '')) c.held = 0 // a new carrier (or none): the carry clock starts over
    c.v = v
    k.log(`${id} -> ${v.step} flags ${v.flags.toString(2)}${v.mess ? ` mess ${v.mess}` : ''}${v.holder ? ` held by ${v.holder.slice(0, 8)}` : ''}${v.wise ? ' (wise)' : ''}: ${why}`)
    k.onChange(id, v)
  }

  /** A carried prop goes back to where it lives (its carrier took too long, was caught, or left). */
  const drop = (id: string, why: string) => {
    if (chain(id).v.holder) set(id, { holder: '' }, why)
  }

  /** Back to the first step (keeping ChainDef.keep bits); wise stays (only a new fight clears it). */
  const rearm = (id: string, why: string) => {
    const c = chain(id)
    set(id, { step: c.def.steps[0], flags: c.v.flags & (c.def.keep ?? 0), mess: '' }, why)
  }

  return {
    get: (id: string): ChainView => chain(id).v,
    /** Seconds left on the chain's current step timer (0: no timer on this step, it's run out, or the chain is off). */
    stepLeft(id: string) {
      const c = chain(id)
      const timer = c.v.off ? undefined : c.def.timers.find((t) => t.step === c.v.step)
      return timer ? Math.max(0, timer.seconds - c.age) : 0
    },
    age: (id: string) => chain(id).age,
    set,
    rearm,

    /** who: the presser's wallet, lower case (a carried prop remembers who has it). */
    press(prop: string, who: string): { id: string; result: PressResult } | null {
      const c = [...live.values()].find((x) => x.def.props.includes(prop))
      if (!c) return null
      const id = c.def.id
      const s = c.v
      const name = who.slice(0, 8)
      if (s.off) return { id, result: 'off' }
      // wise: only the props it still serves another chain with go on (ChainDef.servesWhenWise)
      if (s.wise && !(serving(c) && c.def.servesWhenWise!.props.includes(prop))) return { id, result: 'wise' }
      if (c.hold > 0) {
        k.log(`${id}: ${name} pressed ${prop} while he has his hand on it: ignored`)
        return { id, result: 'ignored' }
      }
      const right = nextPress(c.def, prop, s, viewOf, who)
      if (right && right.take && !who) return { id, result: 'ignored' } // (a pick-up needs to know whose hands)
      if (right) {
        const bits = typeof right.flag === 'function' ? right.flag(s) : right.flag ?? 0
        const next = { ...s, flags: s.flags | bits }
        const step = typeof right.to === 'function' ? right.to(next) : right.to
        const mess = right.mess ? right.mess({ ...next, step }) : ''
        const holder = right.take ? who : right.by === 'holder' ? '' : s.holder ?? ''
        set(id, { flags: next.flags, step, mess, holder }, `${name} ${right.did}`)
        return { id, result: 'right' }
      }
      const wrong = c.def.wrong.find(
        (w) => w.prop === prop && w.when(s) && (!s.mess || (s.mess === w.mess && ((w.flag ?? 0) & ~s.flags) !== 0))
      )
      if (wrong) {
        set(id, { mess: wrong.mess, flags: s.flags | (wrong.flag ?? 0) }, `${name} ${wrong.did}`)
        return { id, result: 'wrong' }
      }
      return { id, result: 'ignored' }
    },

    tick(dt: number) {
      clock += dt
      for (const c of live.values()) {
        c.age += dt
        c.hold = Math.max(0, c.hold - dt)
        if (c.v.off) continue
        // a carried prop's carrier is dawdling (or lost): it goes home
        if (c.v.holder) {
          c.held += dt
          if (c.def.carry && c.held >= c.def.carry.seconds) drop(c.def.id, `carried for ${c.def.carry.seconds}s: back it goes`)
        }
        ;(c.def.flagTimers ?? []).forEach((t, i) => {
          if ((c.v.flags & t.flag) === 0) {
            c.flagAge[i] = 0
            return
          }
          c.flagAge[i] += dt
          if (c.flagAge[i] >= t.seconds) {
            c.flagAge[i] = 0
            set(c.def.id, { flags: c.v.flags & ~t.flag }, 'time (flag)')
          }
        })
        const timer = c.def.timers.find((t) => t.step === c.v.step)
        if (!timer || c.age < timer.seconds) continue
        if (timer.to) set(c.def.id, { step: timer.to }, 'time')
        else if (!c.v.wise || serving(c)) rearm(c.def.id, 're-armed')
      }
    },

    /** A chain landed a hit. With WISE_UP he won't fall for it again this fight. */
    hit(id: string) {
      if (k.wiseUp && live.has(id) && !chain(id).v.wise) set(id, { wise: true }, 'he wises up')
    },

    /** Ignore presses on this chain for a while (his hand is on it). */
    hold(id: string, seconds: number) {
      chain(id).hold = Math.max(chain(id).hold, seconds)
    },

    /** He's fixing a mess (his hand is on it): the chain is put right (Mess.reset, or back to its start), if that
     *  mess is still what's wrong, and ignores presses for holdSeconds (the rest of his fix act). */
    fixed(id: string, mess: string, holdSeconds = 0) {
      const c = chain(id)
      if (c.v.mess !== mess) return
      c.hold = holdSeconds
      c.fixedAt = clock
      const m = c.def.messes.find((x) => x.id === mess)
      if (m && m.reset) set(id, { ...m.reset(c.v), mess: '' }, `he fixed the ${mess}`)
      else rearm(id, `he fixed the ${mess}`)
    },

    drop,
    /** Everything this player is carrying goes home (caught by the chef, or gone from the kitchen). */
    dropBy(who: string, why: string) {
      for (const c of live.values()) if (c.v.holder && c.v.holder === who) drop(c.def.id, why)
    },
    /** The wallets carrying something right now. */
    holders: () => [...live.values()].map((c) => c.v.holder ?? '').filter((h) => h !== ''),

    /** A new fight: every chain fresh (and on), wise and messes cleared. */
    resetAll() {
      for (const c of live.values()) {
        const f = fresh(c.def)
        c.hold = 0
        c.fixedAt = -Infinity
        c.flagAge = f.flagAge
        c.last = null
        set(c.def.id, f.v, 'new fight')
      }
    },

    /** This fight's trap set: the chains listed are on, every other one goes fresh and off. */
    setTrapSet(on: string[], why: string) {
      for (const c of live.values()) {
        const off = !on.includes(c.def.id)
        if (!!c.v.off === off) continue
        const f = fresh(c.def)
        c.hold = 0
        c.fixedAt = -Infinity
        c.flagAge = f.flagAge
        set(c.def.id, { ...f.v, off }, `${off ? 'off' : 'on'} this fight (${why})`)
      }
    },
    isOn: (id: string) => !chain(id).v.off,
    /** On, and not wise yet (or wise but still serving another chain): its stops and summons run. */
    live: (id: string) => chainLive(chain(id).def, chain(id).v, viewOf),
    viewOf,

    /** A mess or chore he can see from where he stands, if any (messes first). */
    spotted(pose: { x: number; z: number; yaw: number }, sight: { range: number; halfAngle: number }): Seen | null {
      for (const c of live.values()) {
        if (c.v.off || clock - c.fixedAt < RENOTICE_SECONDS) continue // off, or just fixed it: not looking for it yet
        const m = c.def.messes.find((x) => x.id === c.v.mess)
        if (m && inSight(pose, m, sight)) return { id: c.def.id, mess: m }
      }
      for (const c of live.values()) {
        if (c.v.wise || c.v.off) continue
        const ch = (c.def.chores ?? []).find((x) => x.when(c.v) && inSight(pose, x, sight))
        if (ch) return { id: c.def.id, chore: ch }
      }
      return null
    },

    /** How far a chain's floor hazard reaches right now (0: nothing there). */
    hazardRadius(id: string, scale: number) {
      const c = chain(id)
      return c.def.hazard && !c.v.off ? c.def.hazard.radius(c.v, c.age, scale) : 0
    },

    /** Call every tick: the chains whose hazard he has just walked into. Both ends are measured against the edge as it
     *  is now, so he must have moved from outside it to inside it: an edge that grows past him doesn't count. */
    stepIn(pos: Spot, place: (id: string) => { x: number; z: number; scale: number }): string[] {
      const entered: string[] = []
      for (const c of live.values()) {
        if (!c.def.hazard) continue
        const last = c.last
        c.last = { x: pos.x, z: pos.z }
        // off, or wise: a chain that already paid never pays again (his tidy mop run shrinks the water while wise)
        if (c.v.off || c.v.wise || !last) continue
        const p = place(c.def.id)
        const r = c.def.hazard.radius(c.v, c.age, p.scale)
        if (r <= 0) continue
        const now = Math.hypot(pos.x - p.x, pos.z - p.z)
        const was = Math.hypot(last.x - p.x, last.z - p.z)
        if (now <= r && was > r) entered.push(c.def.id)
      }
      return entered
    },

    /** He slipped in a chain's hazard: the chain as its hazard says. */
    slipped(id: string, carrying: string) {
      const c = chain(id)
      if (c.def.hazard) set(id, c.def.hazard.slipped(c.v, carrying), carrying ? `he slipped carrying ${carrying}` : 'he slipped')
    }
  }
}

export type ChainRules = ReturnType<typeof createChainRules>

/** Near where he notices it from, and the thing itself inside his sight cone. */
export function inSight(pose: { x: number; z: number; yaw: number }, m: { at: Spot; seenFrom: Spot; radius: number }, sight: { range: number; halfAngle: number }) {
  if (Math.hypot(pose.x - m.seenFrom.x, pose.z - m.seenFrom.z) > m.radius) return false
  if (Math.hypot(pose.x - m.at.x, pose.z - m.at.z) > sight.range) return false
  return Math.abs(angleDiff(pose.yaw, yawDegrees(pose, m.at))) <= sight.halfAngle
}
/** The old name. */
export const messInSight = inSight
