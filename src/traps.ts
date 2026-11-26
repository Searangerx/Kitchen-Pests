// Trap chains on each client (data-driven). The server owns every chain's state
// (./traps-server.ts); this file sends "press" for every press on a chain prop (the server decides what it does),
// follows each synced ChainState, and keeps each prop's glow and hover text in step with it. Each chain's own
// visuals are in ./chains/<id>.draw.ts. Lures (./chains/lures.ts) go the same way: press -> server, glow while
// idle, hover says what it does / that it's going / the cooldown left, visuals in ./chains/lures.draw.ts.
// Glows show while waiting for the fight (the intro's shots point at them) and during it; never once it's over
// (presses only count during the fight: ./traps-server.ts). Chains off this fight never glow.
// Polish pass (unseen in-world): every press gets an instant local answer before the server's: a squash
// and a sparkle on the prop when it will do something, or a shake and a one-line toast (./ui.tsx) saying why not.
// Hovers and tracker lines count down a chain's reset ({left}, ./chains/index.ts), and beacons point at the nearest
// next steps (./chains/draw-kit.ts setupBeacons).
import { engine, pointerEventsSystem, InputAction } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { ChainState, ChefState, room } from './chef/shared'
import { CHAINS, freshView, hoverFor, nextPress, refusal, fillLeft } from './chains'
import type { ChainDef, ChainView } from './chains/types'
import { ChainDraw, find, log, setGlow, setHoverText, nudge, setupBeacons, worldOf } from './chains/draw-kit'
import { burnerDraw } from './chains/burner.draw'
import { floodDraw } from './chains/flood.draw'
import { pantryDraw } from './chains/pantry.draw'
import { ovenDraw } from './chains/oven.draw'
import { walkinDraw } from './chains/walkin.draw'
import { pepperDraw } from './chains/pepper.draw'
import { LURES, freshLure, lureHover, LURE, lureOfProp, canSwapTicket } from './chains/lures'
import type { LureDef } from './chains/lures'
import { LURE_DRAWS } from './chains/lures.draw'
import { burst } from './fx'
import { sfx } from './sfx'
import { intro } from './intro'
import { putDownJustNow } from './carried'

const REACH = 8 // how close you must be to push or turn something (ChainDef.reach / LureDef.reach override it per prop)
const DRAWS: Record<string, ChainDraw> = { burner: burnerDraw, flood: floodDraw, pantry: pantryDraw, oven: ovenDraw, walkin: walkinDraw, pepper: pepperDraw }
// Press feedback (the real trap sound plays when the server's change arrives: ./sfx.ts)
const PRESS_SPARKLE = true
const PRESS_SPARKLE_SIZE = 0.35
const PRESS_SPARKLE_LIFT = 1.5 // metres above the prop's origin
const REFUSE_SOUND_VOLUME = 0.6 // ui_lure_cooldown, pitched down, on a refused press
const REFUSE_SOUND_PITCH = 0.8
const COUNTDOWN_EVERY = 0.5 // seconds between hover countdown refreshes
// Fixtures that are pressed but must not squash or shake (the whole dish sink wobbling, water and all)
const NO_NUDGE = new Set(['Dish Sink'])
// Distractions glow warm white, apart from every trap's own colour (ChainDef.colour)
const LURE_GLOW: [number, number, number] = [1, 0.95, 0.82]

// My wallet, lower case ('' until the profile is there): presses on a hand-carried prop depend on who's asking.
let me = ''
const myAddress = () => {
  if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
  return me
}

/** Glows may show: before and during the fight, not after it. */
let glowsAllowed = true
const views = new Map<string, ChainView>() // the latest view of every chain and lure, to redo glows when that changes
const viewOf = (id: string) => views.get(id) // a wise chain may still serve another one (ChainDef.servesWhenWise)
function fightPhase() {
  for (const [, st] of engine.getEntitiesWith(ChefState)) return st.phase
  return 'lobby'
}

// ---- Refused presses: ./ui.tsx shows the toast ----
let refused: (why: string) => void = () => {}
/** ./ui.tsx: called with a one-line reason whenever a press is refused here (it rate-limits the toasts). */
export function onPressRefused(show: (why: string) => void) {
  refused = show
}

function refuse(prop: string, why: string) {
  const e = find(prop)
  if (e && !NO_NUDGE.has(prop)) nudge(e, 'no')
  sfx('ui_lure_cooldown', undefined, { volume: REFUSE_SOUND_VOLUME, pitch: REFUSE_SOUND_PITCH })
  refused(why)
}

function confirm(prop: string) {
  const e = find(prop)
  if (!e) return
  if (!NO_NUDGE.has(prop)) nudge(e, 'ok')
  const at = PRESS_SPARKLE ? worldOf(e) : null
  if (at) burst('sparkle', Vector3.add(at, Vector3.create(0, PRESS_SPARKLE_LIFT, 0)), PRESS_SPARKLE_SIZE)
}

/** Why this press won't do anything (a guess from the synced state; the server decides), or '' if it will. */
function whyNot(prop: string): string {
  const phase = fightPhase()
  if (phase === 'won' || phase === 'lost') return 'The fight is over'
  if (phase === 'lobby') {
    for (const [, st] of engine.getEntitiesWith(ChefState))
      if (st.startsIn > 0) return `The traps unlock when the fight starts (${st.startsIn}s)`
    return 'The traps unlock when the fight starts: vote to start it'
  }
  if (phase !== 'fight') return 'Wait for the fight to start'
  const lure = lureOfProp(prop)
  if (lure) {
    const v = views.get(lure.id)
    if (!v) return ''
    if (canSwapTicket(lure, prop, v)) return ''
    const left = lureCoolLeft(lure.id)
    switch (v.step) {
      case 'idle':
        return ''
      case 'cooldown':
        return left !== undefined ? `He's wary of it: ready in ${Math.ceil(left)}s` : "He's wary of it: try again soon"
      case 'ignored':
        return left !== undefined ? `He's ignoring distractions for ${Math.ceil(left)}s` : "He's ignoring distractions for now"
      case 'off':
        return 'That one is out of order'
      default:
        return "It's already going"
    }
  }
  const def = CHAINS.find((d) => d.props.includes(prop))
  const v = def ? views.get(def.id) : undefined
  if (!def || !v) return ''
  return fillLeft(refusal(def, prop, v, viewOf, myAddress()), chainStepLeft(def.id))
}

function press(prop: string) {
  if (!isStateSyncronized()) {
    log(`press ${prop}: not connected yet`)
    refuse(prop, 'Still connecting to the kitchen...')
    return
  }
  const why = whyNot(prop)
  if (why) refuse(prop, why)
  else confirm(prop)
  room.send('press', { prop }) // always: the server is the judge
}

// ---- Step clocks: when each chain's step started, on this client's clock (worked back from ChainState.left for a step
// that was already running when we arrived) ----
let clock = 0
const stepSince = new Map<string, number>()
/** Seconds left on a chain's current step timer (a reset, the oven ticking...): timed from when this client saw the
 *  step start, or for a step already running when it arrived, from the server's seconds left (ChainState.left). */
export function chainStepLeft(id: string): number | undefined {
  const since = stepSince.get(id)
  const def = CHAINS.find((d) => d.id === id)
  const v = views.get(id)
  if (since === undefined || !def || !v) return undefined
  const timer = def.timers.find((t) => t.step === v.step)
  return timer ? Math.max(0, timer.seconds - (clock - since)) : undefined
}

/** Glow on the props whose press is next; hover says what each does (or what state it's in). */
function updateProps(def: ChainDef, v: ChainView) {
  views.set(def.id, v)
  for (const prop of def.props) {
    setGlow(prop, glowsAllowed && !!nextPress(def, prop, v, viewOf, myAddress()), def.colour)
    const e = find(prop)
    if (e) setHoverText(e, hoverFor(def, prop, v, viewOf, chainStepLeft(def.id), myAddress()))
  }
}

// ---- Lures ----
let lureClock = 0
const coolUntil = new Map<string, number>() // lure id -> lureClock when its cooldown ends, if we saw it start
let ignoredUntil: number | undefined // when his ENOUGH ends, if we saw it start (it ends for every lure at once)
const lureSeen = new Map<string, ChainView>()
const lureReady: LureDef[] = []

/** Seconds of cooldown (or of being ignored) left on a lure: timed from when this client saw it start, or for one already
 *  running when it arrived, from the server's seconds left (ChainState.left). */
export function lureCoolLeft(id: string): number | undefined {
  const v = lureSeen.get(id)
  const until = v?.step === 'ignored' ? ignoredUntil : coolUntil.get(id)
  return until === undefined ? undefined : Math.max(0, until - lureClock)
}

function updateLure(def: LureDef, v: ChainView) {
  views.set(def.id, v)
  for (const prop of def.props) {
    if (def.pieces.includes(`${prop} Glow`)) setGlow(prop, glowsAllowed && v.step === 'idle', LURE_GLOW)
    const e = find(prop)
    if (e) setHoverText(e, lureHover(def, prop, v, lureCoolLeft(def.id)))
  }
}

function setupLures() {
  for (const def of LURES) {
    const draw = LURE_DRAWS[def.id]
    if (!draw || !def.pieces.every((n) => find(n)) || !draw.setup()) {
      log(`lure ${def.id}: off here (missing pieces)`)
      continue
    }
    lureReady.push(def)
    const v = freshLure()
    for (const prop of def.props) {
      const e = find(prop)
      if (!e) continue
      pointerEventsSystem.onPointerDown(
        { entity: e, opts: { button: InputAction.IA_PRIMARY, hoverText: lureHover(def, prop, v), maxDistance: def.reach ?? REACH } },
        () => press(prop)
      )
    }
    draw.draw(v, false)
    updateLure(def, v)
  }
  let hoverEvery = 0
  const lureSeq = new Map<string, number>()
  engine.addSystem((dt) => {
    lureClock += dt
    hoverEvery -= dt
    for (const [, s] of engine.getEntitiesWith(ChainState)) {
      const def = lureReady.find((d) => d.id === s.id)
      if (!def) continue
      const was = lureSeen.get(s.id)
      // 2026-11-24 playtest ("traps aren't synced"): this only compared step and flags, so a lure switched off for
      // the fight, or a server restart, never redrew on some screens. Follow seq like the chains do.
      const seen = lureSeq.get(s.id)
      if (was && seen === s.seq) continue
      const restarted = seen !== undefined && s.seq < seen // the server came back: what's there now is a fresh start
      lureSeq.set(s.id, s.seq)
      if (was && !restarted && was.step === s.step && was.flags === s.flags && was.off === s.off && was.wise === s.wise && was.mess === s.mess) continue
      const live = !!was && !restarted
      const v = { step: s.step, flags: s.flags, mess: s.mess, wise: s.wise, off: s.off }
      lureSeen.set(s.id, v)
      // a cooldown we saw start runs its full length; one already running when we arrived, what the server says is left
      if (v.step !== 'cooldown') coolUntil.delete(s.id)
      else if (live) coolUntil.set(s.id, lureClock + LURE.cooldownSeconds)
      else if (s.left > 0) coolUntil.set(s.id, lureClock + s.left)
      else coolUntil.delete(s.id)
      // his ENOUGH starts when an idle / going lure is switched to ignored (one off cooldown later joins the same spell)
      if (v.step === 'ignored' && live && was.step !== 'cooldown' && was.step !== 'ignored' && (ignoredUntil === undefined || ignoredUntil <= lureClock))
        ignoredUntil = lureClock + LURE.ignoreSeconds
      if (v.step === 'ignored' && !live) ignoredUntil = s.left > 0 ? lureClock + s.left : undefined
      LURE_DRAWS[def.id].draw(v, live)
      updateLure(def, v)
    }
    // the cooldown countdown on hover, twice a second
    if (hoverEvery <= 0) {
      hoverEvery = 0.5
      for (const def of lureReady) {
        const v = lureSeen.get(def.id)
        if (v && (v.step === 'cooldown' || v.step === 'ignored')) updateLure(def, v)
      }
    }
  })
}

export function setupChains() {
  setupLures()
  const ready: ChainDef[] = []
  for (const def of CHAINS) {
    const draw = DRAWS[def.id]
    if (!draw || !draw.setup()) {
      log(`${def.id}: not drawn (missing pieces)`)
      continue
    }
    ready.push(def)
    const v = freshView(def)
    for (const prop of def.props) {
      const e = find(prop)
      if (!e) continue
      pointerEventsSystem.onPointerDown(
        { entity: e, opts: { button: InputAction.IA_PRIMARY, hoverText: hoverFor(def, prop, v), maxDistance: def.reach?.[prop] ?? REACH } },
        () => press(prop)
      )
    }
    draw.draw(v, false)
    updateProps(def, v)
  }

  // Beacons: over the nearest props that are a chain's next step, during the fight only.
  setupBeacons(
    () => {
      const out: string[] = []
      for (const def of ready) {
        const v = views.get(def.id)
        if (!v) continue
        for (const prop of def.props) if (nextPress(def, prop, v, viewOf, myAddress())) out.push(prop)
      }
      return out
    },
    () => glowsAllowed && !intro.active && fightPhase() === 'fight'
  )

  // Follow the shared state. The first value seen for a chain is what was already there when we arrived.
  const lastSeq = new Map<string, number>()
  const badStep = new Set<string>()
  let countdownEvery = 0
  engine.addSystem((dt) => {
    clock += dt
    // the fight ended (or a new one is coming): glows off / back on
    const allowed = !['won', 'lost'].includes(fightPhase())
    if (allowed !== glowsAllowed) {
      glowsAllowed = allowed
      for (const def of ready) {
        const v = views.get(def.id)
        if (v) updateProps(def, v)
      }
      for (const def of lureReady) {
        const v = views.get(def.id)
        if (v) updateLure(def, v)
      }
    }
    let changed = false
    for (const [, s] of engine.getEntitiesWith(ChainState)) {
      const def = ready.find((d) => d.id === s.id)
      if (!def || lastSeq.get(s.id) === s.seq) continue
      if (!def.steps.includes(s.step)) {
        // a server built from other chain data than this client: say so once instead of silently not drawing
        if (!badStep.has(s.id)) log(`${s.id}: unknown step "${s.step}" from the server (scene and server out of date?)`)
        badStep.add(s.id)
        continue
      }
      changed = true
      const seen = lastSeq.get(s.id)
      const restarted = seen !== undefined && s.seq < seen // seq went backwards: the server restarted, so not a live change
      const live = seen !== undefined && !restarted
      lastSeq.set(s.id, s.seq)
      const was = views.get(s.id)
      if (!live) {
        // arriving mid-step (or the server came back): start the countdown from the server's seconds left
        const timer = def.timers.find((t) => t.step === s.step)
        if (timer && s.left > 0) stepSince.set(s.id, clock - (timer.seconds - s.left))
        else stepSince.delete(s.id)
      }
      else if (!was || was.step !== s.step) stepSince.set(s.id, clock)
      const v = { step: s.step, flags: s.flags, mess: s.mess, wise: s.wise, off: s.off, holder: s.holder }
      // what I was carrying went back where it lives (too slow, caught): say so
      if (live && def.carry && was && was.holder && was.holder === myAddress() && !v.holder && v.step === was.step) refused(putDownJustNow() ? def.carry.back : def.carry.lost)
      DRAWS[def.id].draw(v, live)
      updateProps(def, v)
    }
    // a chain that serves another while wise (the burner's salt for the walk-in) glows by that one's state too
    if (changed)
      for (const def of ready) {
        const v = views.get(def.id)
        if (def.servesWhenWise && v) updateProps(def, v)
      }
    // hover countdowns ("resetting in 7s"), twice a second, for chains on a timed step this client saw start
    countdownEvery -= dt
    if (countdownEvery <= 0) {
      countdownEvery = COUNTDOWN_EVERY
      for (const def of ready) {
        const v = views.get(def.id)
        if (v && chainStepLeft(def.id) !== undefined) updateProps(def, v)
      }
    }
  })
}
