// The lure rules, run by the Multiplayer Server (../traps-server.ts wraps this with the synced
// entities; the chef's brain asks pending() / answer() / release() / done()). Plain code, no engine imports, so the
// simulation runs exactly this. Steps and timings: ./lures.ts.
import { LURE, freshLure, lureOfProp, onStatic, canSwapTicket } from './lures'
import type { LureDef } from './lures'
import type { ChainView } from './types'

// Patience: every lure he deals with (done) is remembered; LURE.patienceAnswers of them within LURE.patienceWindow s
// and he's fed up: every lure that's idle or ringing goes to 'ignored' (and any that come off cooldown meanwhile)
// until LURE.ignoreSeconds have passed, then back to idle.
//
// Stations (LureDef.stations, the Kitchen Radio): flags hold the station (1..n) and keep it through every step change.
// A random one when the rules start (the waiting room before the first fight) and at every reset (resetAll); the fight
// that follows keeps it (the brain no longer re-picks at fight start, which changed the music twice;
// pickStation is kept but unused). Going off static (he retuned it, nobody came, or he had ENOUGH) lands it back on
// the SAME station (owner: static is the prank, the round's song doesn't change).
export type LurePressResult = 'on' | 'busy' | 'cooling' | 'ignored' | 'off'
export type Pending = { id: string; def: LureDef; v: ChainView; pressedAt: number }

export function createLureRules(defs: LureDef[], k: { onChange(id: string, v: ChainView): void; log(msg: string): void; rand?: () => number }) {
  const rand = k.rand ?? Math.random
  let clock = 0
  let dealt: number[] = [] // clock times he dealt with a lure, inside the patience window
  let fedUpUntil = -Infinity
  const fedUp = () => clock < fedUpUntil
  const anyStation = (def: LureDef) => 1 + Math.min(def.stations! - 1, Math.floor(rand() * def.stations!))
  const live = new Map<string, { def: LureDef; v: ChainView; age: number; pressedAt: number; answeredAt: number }>()
  for (const def of defs) {
    const v = freshLure()
    if (def.stations) v.flags = anyStation(def)
    live.set(def.id, { def, v, age: 0, pressedAt: -Infinity, answeredAt: -Infinity })
  }
  const lure = (id: string) => {
    const c = live.get(id)
    if (!c) throw new Error(`no lure "${id}"`)
    return c
  }

  /** station: tune a station lure to this one (otherwise it keeps its station, also when it comes off static). */
  function set(id: string, patch: Partial<ChainView>, why: string, station?: number) {
    const c = lure(id)
    const v = { ...c.v, ...patch }
    let note = ''
    if (c.def.stations) {
      v.flags = station ?? c.v.flags
      if (station !== undefined) note = `, station ${station}`
      else if (onStatic(c.v.step) && !onStatic(v.step) && v.step !== 'off') note = `, off static, back on station ${v.flags}`
    }
    if (v.step !== c.v.step) c.age = 0
    c.v = v
    k.log(`${id} -> ${v.step}${v.flags ? ` (${v.flags})` : ''}: ${why}${note}`)
    k.onChange(id, v)
  }
  const stepIs = (id: string, step: string) => live.has(id) && lure(id).v.step === step

  return {
    get: (id: string): ChainView => lure(id).v,
    has: (id: string) => live.has(id),
    answeredAt: (id: string) => (live.has(id) ? lure(id).answeredAt : -Infinity),
    /** Seconds left on a lure's rest: its cooldown, or his ENOUGH while it's ignored (0 on any other step). */
    restLeft(id: string) {
      const c = lure(id)
      if (c.v.step === 'cooldown') return Math.max(0, LURE.cooldownSeconds - c.age)
      if (c.v.step === 'ignored') return Math.max(0, fedUpUntil - clock)
      return 0
    },

    /** A player pressed something. null: not a lure prop. */
    press(prop: string, who: string): { id: string; result: LurePressResult } | null {
      const def = lureOfProp(prop)
      if (!def || !live.has(def.id)) return null
      const c = lure(def.id)
      const step = c.v.step
      if (step === 'off') return { id: def.id, result: 'off' }
      if (step === 'cooldown') return { id: def.id, result: 'cooling' }
      if (step === 'ignored') return { id: def.id, result: 'ignored' }
      if (canSwapTicket(def, prop, c.v)) {
        c.pressedAt = clock // newer than his answer: he drops the old order for this one (if he still can)
        set(def.id, { step: 'ringing', flags: def.props.indexOf(prop) + 1 }, `${who} swapped the order to ${prop}`)
        return { id: def.id, result: 'on' }
      }
      if (step !== 'idle') return { id: def.id, result: 'busy' }
      c.pressedAt = clock
      set(def.id, { step: 'ringing', flags: def.props.length > 1 ? def.props.indexOf(prop) + 1 : 0 }, `${who} pressed ${prop}`)
      return { id: def.id, result: 'on' }
    },

    tick(dt: number) {
      clock += dt
      for (const c of live.values()) {
        c.age += dt
        if (c.v.step === 'ringing' && c.age >= LURE.ringSeconds) set(c.def.id, { step: 'idle', flags: 0 }, 'nobody came: it stopped by itself')
        else if (c.v.step === 'cooldown' && c.age >= LURE.cooldownSeconds)
          set(c.def.id, { step: fedUp() ? 'ignored' : 'idle', flags: 0 }, fedUp() ? 'rested, but he is fed up with lures' : 'ready again')
        else if (c.v.step === 'ignored' && !fedUp()) set(c.def.id, { step: 'idle', flags: 0 }, 'his patience is back')
      }
    },

    /** He's had enough of lures for now (he ignores them all). */
    fedUp,

    /** The newest lure that's going and waiting for him, if any. */
    pending(): Pending | null {
      let best: Pending | null = null
      for (const c of live.values()) {
        if (c.v.step !== 'ringing') continue
        if (!best || c.pressedAt > best.pressedAt) best = { id: c.def.id, def: c.def, v: c.v, pressedAt: c.pressedAt }
      }
      return best
    },

    /** He's on his way to it. */
    answer(id: string) {
      if (!stepIs(id, 'ringing')) return false
      lure(id).answeredAt = clock
      set(id, { step: 'answering' }, 'he heads over')
      return true
    },

    /** Something more urgent took him off it: it's still going (and times out if he's away too long). */
    release(id: string, why: string) {
      if (stepIs(id, 'answering')) set(id, { step: 'ringing' }, why)
    },

    /** He dealt with it: off, and resting. */
    done(id: string) {
      if (!stepIs(id, 'answering')) return
      set(id, { step: 'cooldown', flags: 0 }, 'he dealt with it')
      dealt = [...dealt.filter((t) => clock - t < LURE.patienceWindow), clock]
      if (dealt.length < LURE.patienceAnswers) return
      // (the window isn't cleared: one more lure soon after he's calmed down sets him off again)
      fedUpUntil = clock + LURE.ignoreSeconds
      for (const c of live.values()) {
        if (c.v.step === 'idle' || c.v.step === 'ringing') set(c.def.id, { step: 'ignored', flags: 0 }, 'he has had ENOUGH of lures')
      }
    },

    /** The fight is over (won or lost): anything still going switches off. The rules stop ticking outside the fight,
     *  so a lure left ringing or answering (the clock ran out, or the last hit landed, on his way to it) kept the
     *  blender jittering, the radio hissing and the bell rocking until the next reset. The radio lands on a station. */
    hush(why: string) {
      for (const c of live.values()) if (c.v.step === 'ringing' || c.v.step === 'answering') set(c.def.id, { step: 'idle', flags: 0 }, why)
    },

    /** Its pieces aren't in the scene. */
    disable(id: string, why: string) {
      if (live.has(id) && !stepIs(id, 'off')) set(id, { step: 'off', flags: 0 }, why)
    },

    /** A fight starts: every station lure (the radio) on a random station (it may be the one it was on). */
    pickStation(why: string) {
      for (const c of live.values()) if (c.def.stations) set(c.def.id, {}, why, anyStation(c.def))
    },

    /** A new fight: every lure that's in the scene back to idle; station lures on a random station. */
    resetAll() {
      dealt = []
      fedUpUntil = -Infinity
      for (const c of live.values()) {
        c.pressedAt = -Infinity
        c.answeredAt = -Infinity
        if (c.def.stations) set(c.def.id, c.v.step === 'off' ? {} : freshLure(), 'new fight', anyStation(c.def))
        else if (c.v.step !== 'off' && c.v.step !== 'idle') set(c.def.id, freshLure(), 'new fight')
      }
    }
  }
}

export type LureRules = ReturnType<typeof createLureRules>
