// Chef errands: a trip written as a list of steps (walk here, do this for so long, branch on a trap,
// score a hit, end) and a small runner that plays it from the server's brain. Plain code, no engine calls (like
// ./nav.ts), so it can be simulated outside the scene. The brain owns walking, turning and ChefState; the runner
// only says which step he's on.
// Builders: milkRun (Hot Burner), flourRun (Pantry Avalanche), toolChore (fetch a tool, do jobs, put it back: the
// mop), carryRun (carry something blind: the plates), fixErrand (messes), lureErrand (lures). ./chain-errands.ts
// builds the chains' ones from their data.
// Interruptions: a chase or a slip suspends the errand; resume() rewinds to the last walk at or before where he was
// (he walks back to the spot and redoes the step there), skipping any walk that needs something he isn't carrying.
// Rules that keep a resume safe:
//  - the rewind never crosses an `end` step: everything between two ends is one branch arm, and a resume stays in
//    the arm it was in. An arm with no usable walk restarts at the arm's first step (if the errand is still wanted).
//  - a `call` runs at most once per trip; a rewind over it does not repeat it. Branches are re-evaluated.
//  - once a hit has landed there's nothing left to come back for, so a suspend then drops the errand.
//  - only an act's `carry` changes what he holds; an errand that puts something down says carry: ''. Ending or
//    cancelling an errand empties his hands.

export type Spot = { x: number; z: number; yaw?: number }

const log = (msg: string) => console.log(`[errands] ${msg}`)

/** Shown on ChefState when the step starts: mode is the label clients animate, says the line over his head,
 *  anim a clip that overrides the one clients would pick from mode (client.ts maps clips the model lacks). */
type Shown = { mode?: string; says?: string; anim?: string }
export type Walk = Shown & {
  walk: Spot
  speed?: number // m/s; the brain's walk speed if left out
  snap?: boolean // face walk.yaw on arrival
  needs?: string // only resume here while carrying this
  again?: string // the line when an interrupted errand resumes at this walk
}
export type Act = Shown & {
  act: string // what he's doing (for the log; clients go by mode and anim)
  seconds: number
  face?: number // yaw he turns toward while doing it
  carry?: string // what he's holding once it's done ('' puts it down)
  blind?: boolean // too busy to notice anyone (face in the soup)
  sweep?: number // look around: swing this many degrees either side of `face` (one full sweep over the act)
}
export type Hit = Shown & { hit: string; seconds: number; chain: string } // a trap paid off: counts as a hit
/** An errand to start, at a label, with a first line ('' for none). */
export type Begin = { errand: Errand; label?: string; says?: string }
// loop: carry on from that station. then: an errand to go straight on to instead (the brain starts it), if it gives one.
export type End = { end: true; says?: string; loop?: { wp: number; pause: number }; then?: () => Errand | Begin | undefined }
// call: runs once per trip (a rewind over it doesn't repeat it); every: runs each time he gets to it (it must be
// safe to repeat: a chore job's start, which only acts if the job still needs doing)
export type Step = Walk | Act | Hit | End | { label: string } | { branch: () => string } | { call: () => void; every?: boolean }
export type Errand = {
  id: string
  blind?: boolean // ignores sight reports for the whole trip
  wanted?: (carrying: string) => boolean // still worth resuming after an interruption? (what he has in hand)
  // May a lure (../chains/lures.ts) take him off it? true: any time; a label: only before that step (his point of no
  // return); left out: never. Never during a blind act or a hit either way.
  yields?: true | string
  // It was dropped before it finished (a reset, time up, no longer wanted on a resume): put right whatever the trip
  // left half done, e.g. a carried prop whose chain still says he has it. carrying: what he had in hand.
  dropped?: (carrying: string) => void
  steps: Step[]
}

/** What the brain does for the runner. */
export type ErrandIO = {
  enter(step: Walk | Act | Hit, says: string | undefined): void
  walkTo(spot: Spot, speed: number | undefined, dt: number): boolean
  face(yaw: number, dt: number): void
  snap(yaw: number): void
  hit(step: Hit): void
  finish(end: End): void
}

const isTimed = (s: Step): s is Walk | Act | Hit => 'walk' in s || 'act' in s || 'hit' in s
const STEP_GUARD = 64 // instant steps one frame may run; more means a branch loop with nothing timed

export function createRunner() {
  let errand: Errand | null = null
  let pc = 0
  let t = 0 // seconds in the current step
  let entered = false
  let suspended = false
  let paid = false // a hit landed on this trip
  let carrying = ''
  let says: string | undefined // replaces the next step's line (a resume, or a quiet start)
  const ran = new Set<number>() // calls already made on this trip

  const at = (label: string) => {
    const i = errand ? errand.steps.findIndex((s) => 'label' in s && s.label === label) : -1
    if (i >= 0) return i
    log(`${errand ? errand.id : '?'}: no label "${label}", ending the errand`)
    return errand ? errand.steps.length : 0
  }

  function cancel() {
    errand = null
    pc = 0
    t = 0
    entered = false
    suspended = false
    paid = false
    carrying = ''
    says = undefined
    ran.clear()
  }
  /** Drop the trip before it's done: its dropped hook first (with what he had in hand), then clear. */
  function abandon() {
    const e = errand
    const had = carrying
    cancel()
    e?.dropped?.(had)
  }

  return {
    /** Begin an errand (at a label, if given). The brain then ticks it with dt 0 so the first step shows at once. */
    start(e: Errand, label?: string, line?: string) {
      cancel()
      errand = e
      pc = label ? at(label) : 0
      says = line
    },

    tick(dt: number, io: ErrandIO) {
      // instant steps (label, call, branch) run back to back; a timed step that finishes hands over in the same frame
      for (let guard = 0; errand && !suspended; guard++) {
        if (guard >= STEP_GUARD) {
          log(`${errand.id}: ${STEP_GUARD} steps in one frame (a branch loop?), giving up`)
          abandon()
          io.finish({ end: true })
          return
        }
        const s = errand.steps[pc]
        if (!s || 'end' in s) {
          cancel()
          io.finish(s && 'end' in s ? s : { end: true })
          return
        }
        if ('label' in s) {
          pc++
          continue
        }
        if ('call' in s) {
          if (s.every || !ran.has(pc)) {
            ran.add(pc)
            s.call()
          }
          pc++
          continue
        }
        if ('branch' in s) {
          pc = at(s.branch())
          continue
        }
        if (!entered) {
          entered = true
          t = 0
          io.enter(s, says ?? s.says)
          says = undefined
          if ('hit' in s) {
            paid = true
            io.hit(s)
          }
        }
        if ('walk' in s) {
          if (!io.walkTo(s.walk, s.speed, dt)) return
          if (s.snap && s.walk.yaw !== undefined) io.snap(s.walk.yaw)
        } else {
          t += dt
          if ('act' in s && s.face !== undefined) {
            io.face(s.sweep ? s.face + Math.sin((Math.min(t, s.seconds) / s.seconds) * Math.PI * 2) * s.sweep : s.face, dt)
          }
          if (t < s.seconds) return
          if ('act' in s && s.carry !== undefined) carrying = s.carry
        }
        pc++
        entered = false
        dt = 0 // the next step starts this frame; its time counts from the next
      }
    },

    /** Something more urgent (a chase, a slip): park the errand. After the payoff there's nothing to come back to. */
    suspend() {
      if (!errand || suspended) return
      if (paid) abandon()
      else suspended = true
    },

    /** Pick a parked errand back up. False (and dropped) if it's no longer wanted. */
    resume(): boolean {
      if (!errand || !suspended) return false
      if (errand.wanted && !errand.wanted(carrying)) {
        abandon()
        return false
      }
      // back to the last usable walk in this branch arm, else to the arm's start
      let i = Math.min(pc, errand.steps.length - 1)
      let armStart = 0
      for (; i >= 0; i--) {
        const s = errand.steps[i]
        if ('end' in s && i < pc) {
          armStart = i + 1
          i = -1
          break
        }
        if ('walk' in s && (!s.needs || s.needs === carrying)) break
      }
      const w = i >= 0 ? (errand.steps[i] as Walk) : null
      pc = w ? i : armStart
      entered = false
      suspended = false
      says = w ? w.again : undefined
      return true
    },

    cancel,
    abandon,
    /** What he had in hand is gone (smashed in a slip): his hands are empty, the trip carries on knowing it. */
    letGo() {
      carrying = ''
    },
    active: () => errand !== null,
    suspended: () => errand !== null && suspended,
    id: () => (errand ? errand.id : ''),
    carrying: () => carrying,
    /** May a sight report interrupt him right now? */
    canSee() {
      if (!errand || suspended || errand.blind) return false
      const s = errand.steps[pc]
      if (!s || !isTimed(s)) return true
      return !('hit' in s) && !('act' in s && s.blind)
    },
    /** May a lure take him off this errand right now? (Errand.yields) */
    canYield() {
      if (!errand || suspended || paid || errand.yields === undefined) return false
      if (errand.yields !== true) {
        const until = errand.yields
        const i = errand.steps.findIndex((x) => 'label' in x && x.label === until)
        if (i >= 0 && pc >= i) return false
      }
      const s = errand.steps[pc]
      return !s || !isTimed(s) || (!('hit' in s) && !('act' in s && s.blind))
    },
    /** For the log and the simulation. */
    where() {
      const s = errand ? errand.steps[pc] : undefined
      if (!s) return ''
      if ('walk' in s) return `walk(${s.mode ?? ''})`
      if ('act' in s) return `act(${s.act})`
      if ('hit' in s) return `hit(${s.hit})`
      return '?'
    }
  }
}

export type Runner = ReturnType<typeof createRunner>

/** What the milk run asks of the Hot Burner (../chains/burner.ts burnerHooks). */
export type BurnerHooks = {
  needsMilk(): boolean
  isHot(): boolean
  tasted(): void
  burnt(): void
  fixed(): void
}

/** What the milk run asks of the Walk-in Lock-in (../chains/walkin.ts walkinHooks). */
export type WalkInHooks = {
  on(): boolean // the chain is part of this fight: the milk is fetched from inside the walk-in
  frosty(): boolean // the thermostat was turned cold too soon (mess 'frost')
  defrost(): void
  shutsBehind(): boolean // the wedge is gone: the door swings shut behind him
  slam(): void
  isCold(): boolean
  frozen(): void // he bursts out frozen (also drops the milk: the soup goes back to 'salted')
  shoulder(): void
  rewedge(): void
}
export type WalkInTrip = {
  door: Spot // where he "goes in" (hidden while inside: mode 'inside')
  thermo: Spot // where he turns the thermostat back
  wedge: Spot // where he puts the wedge back
  seconds: { grab: number; bang: number; shiver: number; shoulder: number; wedge: number; defrost: number }
  chain: string // the chain the freeze counts for
  after?: { wp: number; pause: number } // carry on along the loop here after the freeze
  hooks: WalkInHooks
}

/** The walk-in arms of the milk run (fetched from inside; see ../chains/walkin.ts). Each arm ends before the next. */
function walkInSteps(w: WalkInTrip, jug: string, speed: number, fetchSays: string, fetchAgain: string): Step[] {
  const h = w.hooks
  const sec = w.seconds
  return [
    { label: 'walkin' },
    { walk: w.door, speed, snap: true, mode: 'fetch', says: fetchSays, again: fetchAgain },
    { branch: () => (h.frosty() ? 'defrost' : 'enter') },
    { end: true },
    // the thermostat was turned cold too soon: he turns it back first, then goes in
    { label: 'defrost' },
    { walk: w.thermo, speed, snap: true, mode: 'fix', says: 'Brrr! Who turned my walk-in to ICE?!', again: 'Now... that THERMOSTAT!' },
    { call: h.defrost },
    { act: 'TurnKnob', anim: 'TurnKnob', seconds: sec.defrost, face: w.thermo.yaw, mode: 'fix', says: 'Back to NORMAL. Pests...' },
    { walk: w.door, speed, snap: true, mode: 'fetch', says: 'Now... my MILK.', again: 'The MILK!' },
    { branch: () => 'enter' },
    { end: true },
    // inside: hidden, sees nothing
    { label: 'enter' },
    { act: 'GrabMilk', seconds: sec.grab, face: w.door.yaw, carry: jug, blind: true, mode: 'inside', says: 'Milk, milk... where is the MILK...' },
    { branch: () => (h.shutsBehind() ? 'locked' : 'return') },
    { end: true },
    { label: 'locked' },
    { call: h.slam },
    { act: 'BangDoor', anim: 'BangDoor', seconds: sec.bang, face: w.door.yaw, blind: true, mode: 'inside', says: 'HEY! Who shut the DOOR?! LET ME OUT!' },
    { branch: () => (h.isCold() ? 'frozen' : 'shoulder') },
    { end: true },
    { label: 'frozen' },
    { call: h.frozen },
    { act: 'Drop milk', seconds: 0, carry: '', mode: 'frozen' }, // the jug goes back where it lives
    { hit: 'Shiver', anim: 'Shiver', seconds: sec.shiver, chain: w.chain, mode: 'frozen', says: "B-B-BRRRR!! I'm FROZEN STIFF!" },
    { end: true, says: 'Brrr... forget the MILK.', loop: w.after },
    { label: 'shoulder' },
    { call: h.shoulder },
    { act: 'ShoulderDoor', anim: 'ShoulderDoor', seconds: sec.shoulder, face: w.door.yaw, blind: true, mode: 'fix', says: 'Hmph! Stupid DOOR!' },
    { walk: w.wedge, speed, snap: true, mode: 'fix', again: 'That WEDGE...' },
    { call: h.rewedge },
    { act: 'PlaceWedge', anim: 'PlaceWedge', seconds: sec.wedge, face: w.wedge.yaw, mode: 'fix', says: 'And STAY open this time!' },
    { branch: () => 'return' },
    { end: true }
  ]
}

/**
 * Hot Burner: taste the salted soup, stomp to the walk-in for milk (his back is turned: the window to turn the
 * knob), bring it back with his hand on the burner. Hot: a hit. Not hot: the soup's fixed and he carries on.
 * Start it at 'fetch' to pick a dropped run back up (he still owes the soup its milk).
 * With the Walk-in Lock-in on (walkIn.hooks.on()) he fetches the milk from inside the walk-in instead (walkInSteps).
 */
export function milkRun(k: {
  range: Spot
  milk: Spot
  burnSpot: Spot
  jug: string // the prop he carries back
  tasteSeconds: number
  milkSeconds: number
  burnSeconds: number
  speed: number
  afterFix: { wp: number; pause: number } // the station loop just after the range
  burner: BurnerHooks
  walkIn?: WalkInTrip
  dropped?: () => void // dropped half done (a reset, time up): e.g. the walk-in door left shut behind him
}): Errand {
  const fetchSays = 'BLECH!! Too SALTY! I need MILK!'
  const fetchAgain = 'The milk! I was getting the MILK!'
  const w = k.walkIn
  return {
    id: 'milk-run',
    wanted: () => k.burner.needsMilk(),
    dropped: k.dropped,
    yields: 'return', // a lure can call him away on the way to the milk; once he has the jug he's committed
    steps: [
      { label: 'taste' },
      { walk: k.range, mode: 'taste' }, // he's already there; somewhere for a resume to come back to
      { act: 'Taste', seconds: k.tasteSeconds, face: k.range.yaw, blind: true, mode: 'taste', says: 'Mmm, let me taste...' },
      { call: () => k.burner.tasted() },
      { label: 'fetch' },
      { branch: () => (w && w.hooks.on() ? 'walkin' : 'corner') },
      { end: true },
      ...(w ? walkInSteps(w, k.jug, k.speed, fetchSays, fetchAgain) : []),
      { label: 'corner' },
      { walk: k.milk, speed: k.speed, mode: 'fetch', says: fetchSays, again: fetchAgain },
      { act: 'GrabMilk', seconds: k.milkSeconds, face: k.milk.yaw, carry: k.jug },
      { label: 'return' },
      {
        walk: k.burnSpot,
        speed: k.speed,
        snap: true,
        needs: k.jug, // interrupted without the jug? he goes back for it
        mode: 'return',
        says: 'Milk, milk, milk...',
        again: 'Now, where was I... the SOUP!'
      },
      { branch: () => (k.burner.isHot() ? 'burn' : k.burner.needsMilk() ? 'fix' : 'done') },
      { label: 'burn' },
      { call: () => k.burner.burnt() },
      { hit: 'Burn', seconds: k.burnSeconds, chain: 'burner', mode: 'burn', says: 'YEOWWW!! HOT! HOT! HOT!' },
      { end: true, loop: k.afterFix }, // on round his loop from the station after the range
      { label: 'fix' },
      { call: () => k.burner.fixed() },
      { end: true, says: 'Ahh... MUCH better.', loop: k.afterFix },
      { label: 'done' },
      { end: true }
      // (the 'lean' arm is gone. He used to start here when he arrived to find the burner already on, and
      // burn himself with no taste and no milk run: salt + knob straight away always paid. The burner only pays when
      // he sets the milk down after a milk run: the 'return' walk above, which needs the jug.)
    ]
  }
}

/** What the flour run asks of the Pantry Avalanche (../chains/pantry.ts pantryHooks). */
export type PantryHooks = {
  needsFlour(): boolean // the tin is empty and he hasn't refilled it yet
  checked(): void // he found the tin empty: off to the pantry
  sackUp(): boolean
  allCans(): boolean
  fall(): void
  gotFlour(): void // he has his flour (no fall): on his way back to refill
  pushBack(): void // he pushes the cans back from the shelf edge
  refilled(): void
}

/**
 * Pantry Avalanche: at the prep table he finds his flour tin empty (ReadEmpty), stomps off to dry storage (a lure can
 * still call him away on the way), and there:
 *  - sack on the top shelf and every can at the edge: he reaches up, the cans come down on him (a hit)
 *  - sack on the floor: he scoops flour from it, walks back and refills the tin (the players were too slow)
 *  - sack up, cans not all at the edge: he reaches up, gets it safely, pushes the cans back, walks back, refills
 * Start it at 'fetch' / 'storage' / 'refill' to pick a dropped run back up from the chain's step.
 */
export function flourRun(k: {
  prep: Spot // his prep-table stop, facing the tin
  storage: Spot // his dry-storage stop, facing the shelves
  sackFace: number // yaw toward the sack on the bottom shelf
  seconds: { check: number; scoop: number; reach: number; push: number; refill: number; bonked: number }
  speed: number
  afterRefill?: { wp: number; pause: number }
  afterBonk?: { wp: number; pause: number } // on round his loop after the hit (not back to the prep table)
  pantry: PantryHooks
}): Errand {
  const p = k.pantry
  const sec = k.seconds
  const atShelf = (again?: string): Walk => ({ walk: k.storage, speed: k.speed, snap: true, mode: 'fetch', again })
  return {
    id: 'flour-run',
    wanted: () => p.needsFlour(),
    yields: 'storage', // a lure can call him away on the way to the pantry; once he's there he's committed
    steps: [
      { label: 'check' },
      { walk: k.prep, mode: 'check' }, // he's already there; somewhere for a resume to come back to
      { act: 'ReadEmpty', anim: 'ReadEmpty', seconds: sec.check, face: k.prep.yaw, mode: 'check', says: 'Hm? My tin... OUT OF FLOUR?!' },
      { call: p.checked },
      { label: 'fetch' },
      { walk: k.storage, speed: k.speed, snap: true, mode: 'fetch', says: 'The PANTRY! I need FLOUR!', again: 'My FLOUR! To the pantry!' },
      { label: 'storage' },
      { branch: () => (!p.sackUp() ? 'scoop' : p.allCans() ? 'bonk' : 'safe') },
      { label: 'bonk' },
      atShelf(),
      { act: 'ReachUp', seconds: sec.reach, face: k.storage.yaw, blind: true, mode: 'reachup', says: "Where's my FLOUR...? Up THERE?!" },
      { call: p.fall },
      { hit: 'Bonked', seconds: sec.bonked, chain: 'pantry', mode: 'bonked', says: 'OW! OW! OWWW!! My HEAD!' },
      { end: true, loop: k.afterBonk },
      { label: 'scoop' },
      atShelf('Now, where was I... my FLOUR!'),
      { call: p.gotFlour },
      { act: 'ScoopFlour', anim: 'ScoopFlour', seconds: sec.scoop, face: k.sackFace, mode: 'fetch', says: 'Ahh, there you are. Plenty of FLOUR.' },
      { branch: () => 'refill' },
      { end: true },
      { label: 'safe' },
      atShelf('Now, where was I... my FLOUR!'),
      { call: p.gotFlour },
      { act: 'ReachUp', seconds: sec.reach, face: k.storage.yaw, mode: 'reachup', says: 'My flour up THERE?! Who... got it. PHEW.' },
      { call: p.pushBack },
      { act: 'PushBack', anim: 'PushBack', seconds: sec.push, face: k.storage.yaw, mode: 'fix', says: 'And my CANS on the edge?! Back you go!' },
      { branch: () => 'refill' },
      { end: true },
      { label: 'refill' },
      { walk: k.prep, speed: k.speed, snap: true, mode: 'return', says: 'Flour, flour, flour...', again: 'Now, where was I... my FLOUR!' },
      { call: p.refilled },
      { act: 'Refill', anim: 'Refill', seconds: sec.refill, face: k.prep.yaw, mode: 'fix', says: 'There. A nice FULL tin.' },
      { end: true, loop: k.afterRefill }
    ]
  }
}

/** One piece of work on a tool chore. start() runs once per trip as the act starts (his hand is on it); done() says
 *  whether it still needs doing (a resume skips what's done). */
export type ChoreJob = { act: string; anim: string; seconds: number; face?: number; sweep?: number; says: string; start(): void; done(): boolean }

/**
 * A chore with a tool: fetch it, walk to the work, do each job that still needs doing, put the tool back. A lure can
 * call him away until he has the tool. Resume-safe: an interruption brings him back to the work (tool in hand) and
 * the jobs are re-checked; with nothing left to do he just puts the tool away. Used by the Sink Flood mop.
 */
export function toolChore(k: {
  id: string
  tool: { stand: Spot; carry: string; grab: { anim: string; seconds: number }; stow: { anim: string; seconds: number } }
  says: { fetch: string; fetchAgain?: string; work: string; workAgain?: string; stow: string; stowAgain?: string }
  work: Spot
  mode: string // what clients see while he works (ChefState.mode)
  jobs: ChoreJob[]
  speed: number
  loop?: { wp: number; pause: number }
  dropped?: () => void // dropped half done (a reset, time up): put the chain right
}): Errand {
  const t = k.tool
  const next = (from: number) => {
    for (let i = from; i < k.jobs.length; i++) if (!k.jobs[i].done()) return `job${i}`
    return 'stow'
  }
  const jobs: Step[] = []
  k.jobs.forEach((j, i) => {
    jobs.push(
      { label: `job${i}` },
      { call: j.start, every: true }, // again on a resume if the job still isn't done (the chain may have moved on)
      { act: j.act, anim: j.anim, seconds: j.seconds, face: j.face, sweep: j.sweep, mode: k.mode, says: j.says },
      { branch: () => next(i + 1) }
    )
  })
  return {
    id: k.id,
    wanted: (carrying) => carrying === t.carry || next(0) !== 'stow',
    yields: 'got',
    dropped: k.dropped,
    steps: [
      { walk: t.stand, speed: k.speed, snap: true, mode: 'fetch', says: k.says.fetch, again: k.says.fetchAgain },
      { act: `Grab ${t.carry}`, anim: t.grab.anim, seconds: t.grab.seconds, face: t.stand.yaw, carry: t.carry, mode: 'fetch' },
      { label: 'got' },
      { walk: k.work, speed: k.speed, snap: true, needs: t.carry, mode: k.mode, says: k.says.work, again: k.says.workAgain },
      { branch: () => next(0) },
      ...jobs,
      { label: 'stow' },
      { walk: t.stand, speed: k.speed, snap: true, needs: t.carry, mode: 'return', says: k.says.stow, again: k.says.stowAgain },
      { act: `Stow ${t.carry}`, anim: t.stow.anim, seconds: t.stow.seconds, face: t.stand.yaw, carry: '', mode: 'return' },
      { end: true, loop: k.loop }
    ]
  }
}

/**
 * Carry something from one place to another with his view blocked (blind for the whole trip, and no lure takes him
 * off it): walk over, pick it up, walk it across, set it down. picked() / dropped() run as each act ends. A floor
 * hazard on the way is the brain's business (it may end the trip with a slip). Used by the dirty plate stack.
 */
export function carryRun(k: {
  id: string
  carry: string
  pick: { stand: Spot; anim: string; seconds: number; walkSays: string; says: string }
  drop: { stand: Spot; anim: string; seconds: number; walkSays: string; walkAnim: string; says: string; walkMode?: string }
  speed: number
  carrySpeed: number
  blind?: boolean // false: he can see where he's going (default true: the plate stack blocks his view)
  wanted(): boolean
  picked(): void
  dropped(): void
  abandoned?: () => void // the trip was dropped half way (a reset, time up): the prop goes back (its chain says where)
  loop?: { wp: number; pause: number }
}): Errand {
  return {
    id: k.id,
    blind: k.blind ?? true,
    wanted: () => k.wanted(),
    dropped: k.abandoned,
    steps: [
      { walk: k.pick.stand, speed: k.speed, snap: true, mode: 'fetch', says: k.pick.walkSays },
      { act: `Pick up ${k.carry}`, anim: k.pick.anim, seconds: k.pick.seconds, face: k.pick.stand.yaw, carry: k.carry, mode: 'fetch', says: k.pick.says },
      { call: k.picked },
      { walk: k.drop.stand, speed: k.carrySpeed, snap: true, needs: k.carry, mode: k.drop.walkMode ?? 'carrystack', anim: k.drop.walkAnim, says: k.drop.walkSays },
      { act: `Set down ${k.carry}`, anim: k.drop.anim, seconds: k.drop.seconds, face: k.drop.stand.yaw, carry: '', mode: 'fix', says: k.drop.says },
      { call: k.dropped },
      { end: true, loop: k.loop }
    ]
  }
}

/** How he puts a mess right (../chains/types.ts Mess.fix). */
export type FixTrip = {
  stand: Spot // where he stands to fix it (with yaw: facing it)
  anim: string // the clip while he fixes it
  seconds: number
  walkSays: string // as he heads over
  says: string // the grumble while fixing
  // 2026-11-25: after the fix he thinks out loud about why it didn't work, a hint at the rule (never the answer):
  // players who watch him learn the trap. Shown as a caption; no voice clip yet.
  explains?: string
  again?: string // heading back after an interruption
  after?: string // CHEF_LOOP label he carries on after; nearest station if left out
}

/**
 * A mess fix: walk over, check it's still there, fix it, carry on. The clear runs as the fix act starts (his hand is
 * on it), so a press during the act can't undo what he's seen to; a call runs once per trip, and once it has run
 * still() is false, so an interruption after it drops the errand.
 */
/** How long he stands thinking out loud after a fix or a near miss (FixTrip.explains), long enough to read. */
export const EXPLAIN_SECONDS = 2.8

export function fixErrand(k: {
  id: string
  trip: FixTrip
  speed: number
  still(): boolean // the mess is still there
  clear(): void
  loop?: { wp: number; pause: number }
  instead?: () => Errand | undefined // the mess went, but something else wants doing right here (the soup got salted)
}): Errand {
  const f = k.trip
  return {
    id: k.id,
    wanted: () => k.still() || !!k.instead?.(),
    yields: true, // a lure takes him off it; the mess stays, and he notices it again on his rounds
    steps: [
      { walk: f.stand, speed: k.speed, snap: true, mode: 'fix', says: f.walkSays, again: f.again },
      { branch: () => (k.still() ? 'fix' : k.instead?.() ? 'instead' : 'gone') },
      { label: 'fix' },
      { call: k.clear }, // his hand is on it: the mess is gone now, and the chain ignores presses during the act
      { act: f.anim, anim: f.anim, seconds: f.seconds, face: f.stand.yaw, mode: 'fix', says: f.says },
      ...(f.explains ? [{ act: 'Explain', anim: 'Fume', seconds: EXPLAIN_SECONDS, face: f.stand.yaw, mode: 'fix', says: f.explains }] : []),
      // fixed: anything else wanting doing right here goes next (the flame off, then the salted soup tasted)
      { end: true, loop: k.loop, then: k.instead },
      { label: 'instead' },
      { end: true, then: k.instead },
      { label: 'gone' },
      { end: true, says: 'Hm. Must have imagined it.', loop: k.loop }
    ]
  }
}

/** One piece of an after-hit clean-up: walk to `stand`, do the act. start() runs as the act starts (his hand is on it:
 *  the chain changes then); done() says whether it's already done (skipped; left out: it's part of the act, and is
 *  done whenever he gets to it). */
export type TidyJob = { stand: Spot; act: string; anim: string; seconds: number; says: string; walkSays?: string; again?: string; start(): void; done?(): boolean }

/**
 * After a chain paid (WISE_UP), he cleans up after it, grumbling (ChainDef.tidy): each job that isn't done yet, in
 * order. A lure can call him away from it (it's still due afterwards); a chase suspends it and he comes back to the job
 * he was on. Ends on his loop. Nothing in it is blind.
 */
export function tidyRun(k: { id: string; jobs: TidyJob[]; speed: number; wanted(): boolean; loop?: { wp: number; pause: number } }): Errand {
  const next = (from: number) => {
    for (let i = from; i < k.jobs.length; i++) if (!k.jobs[i].done?.()) return `job${i}`
    return 'end'
  }
  const steps: Step[] = [{ branch: () => next(0) }]
  k.jobs.forEach((j, i) => {
    steps.push(
      { label: `job${i}` },
      { walk: j.stand, speed: k.speed, snap: true, mode: 'fix', says: j.walkSays, again: j.again },
      { call: j.start, every: true },
      { act: j.act, anim: j.anim, seconds: j.seconds, face: j.stand.yaw, mode: 'fix', says: j.says },
      { branch: () => next(i + 1) }
    )
  })
  steps.push({ label: 'end' }, { end: true, loop: k.loop })
  return { id: k.id, wanted: () => k.wanted(), yields: true, steps }
}

/** How he answers a lure (../chains/lures.ts LureDef.trip). */
export type LureTrip = {
  stand?: Spot // where he walks to deal with it; left out: he deals with it from where he is (reads it from afar)
  face: number // yaw while dealing with it, and the middle of the look-around
  anim: string // the clip while dealing with it
  seconds: number
  walkSays?: string // as he heads over
  says: string // while dealing with it
  again?: string // heading back after an interruption
  look: { seconds: number; sweep: number; says: string } // then he looks round for whoever did it
}

/**
 * A lure: walk over (he still sees people on the way), deal with it (the call, as the act starts, switches it off
 * and starts its cooldown), look round for the culprit, carry on. Nothing in it is blind, and it yields to a newer lure.
 * If that answer used up his patience (fedUp, ../chains/lure-rules.ts) he fumes instead of looking round. then: an
 * errand to go straight on to where he ends up (a station's errand, e.g. the plates at the pass after the bell).
 */
export function lureErrand(k: {
  id: string
  trip: LureTrip
  speed: number
  still(): boolean // still going and his to answer
  done(): void
  loop?: { wp: number; pause: number }
  fedUp?: () => boolean
  enough?: { anim: string; seconds: number; says: string }
  then?: () => Errand | Begin | undefined
}): Errand {
  const f = k.trip
  const walk: Step[] = f.stand ? [{ walk: f.stand, speed: k.speed, snap: true, mode: 'lure', says: f.walkSays, again: f.again }] : []
  const e = k.enough
  return {
    id: k.id,
    wanted: k.still,
    yields: true,
    steps: [
      ...walk,
      { branch: () => (k.still() ? 'answer' : 'gone') },
      { label: 'answer' },
      { call: k.done }, // his hand is on it: off and cooling down from here (presses meanwhile are refused)
      { act: f.anim, anim: f.anim, seconds: f.seconds, face: f.face, mode: 'lure', says: f.stand ? f.says : f.walkSays ?? f.says },
      { branch: () => (e && k.fedUp?.() ? 'enough' : 'look') },
      { label: 'look' },
      { act: 'LookAround', anim: 'LookAround', seconds: f.look.seconds, face: f.face, sweep: f.look.sweep, mode: 'search', says: f.look.says },
      { end: true, loop: k.loop, then: k.then },
      { label: 'enough' },
      { act: 'Fume', anim: e ? e.anim : 'Idle', seconds: e ? e.seconds : 0, face: f.face, mode: 'search', says: e ? e.says : '' },
      { end: true, loop: k.loop, then: k.then },
      { label: 'gone' },
      { end: true, says: 'Hm. Stopped by itself, did it?', loop: k.loop }
    ]
  }
}

/** What the oven run asks of Oven Mitts (../chains/oven.ts ovenHooks). */
export type OvenRunHooks = {
  answer(): void // he's on his way: the ring is answered
  runWanted(): boolean
  mittsHidden(): boolean
  wearing(): void
  serving(): void
  served(): void
  burnt(): void
}

/**
 * Oven Mitts: the timer rang (a chain summon, answered like a lure). He hurries to where his mitts live, and
 *  - mitts gone: looks round for them, gives up, grabs the tray bare-handed (the hit)
 *  - mitts there: puts them on, takes the tray out safely, hangs them back (no hit; the chain re-arms)
 * No lure takes him off it (the buns!), and it's resume-safe: each arm starts with a walk.
 */
export function ovenRun(k: {
  mitts: Spot // facing where his mitts live
  oven: Spot // facing the tray
  mittsCarry: string
  seconds: { search: number; mittsOn: number; take: number; hang: number; burn: number }
  speed: number
  chain: string
  after?: { wp: number; pause: number }
  oven_: OvenRunHooks
  dropped?: () => void
}): Errand {
  const h = k.oven_
  const sec = k.seconds
  const atMitts = (again?: string): Walk => ({ walk: k.mitts, speed: k.speed, snap: true, mode: 'lure', again })
  return {
    id: 'oven-run',
    wanted: h.runWanted,
    dropped: k.dropped,
    steps: [
      { call: h.answer },
      { walk: k.mitts, speed: k.speed, snap: true, mode: 'lure', says: 'DING?! My BUNS!', again: 'My BUNS! The timer!' },
      { branch: () => (h.mittsHidden() ? 'search' : 'safe') },
      { end: true },
      { label: 'search' },
      atMitts('My MITTS...'),
      { act: 'Search', anim: 'Search', seconds: sec.search, face: k.mitts.yaw, sweep: 60, mode: 'search', says: 'Where are my MITTS?!' },
      { walk: k.oven, speed: k.speed, snap: true, mode: 'return', says: 'Fine! No mitts! My buns are BURNING!', again: 'My BUNS!' },
      { call: h.burnt },
      { hit: 'OvenGrab', anim: 'OvenGrab', seconds: sec.burn, chain: k.chain, mode: 'scald', says: 'HOT HOT HOT!! YEOWWW!' },
      { end: true, loop: k.after },
      { label: 'safe' },
      atMitts('My BUNS! The timer!'),
      { call: h.wearing },
      { act: 'PutOnMitts', anim: 'PutOnMitts', seconds: sec.mittsOn, face: k.mitts.yaw, carry: k.mittsCarry, mode: 'fetch', says: 'Mitts ON...' },
      { walk: k.oven, speed: k.speed, snap: true, needs: k.mittsCarry, mode: 'return', says: 'Buns, buns, BUNS...', again: 'Now... my BUNS.' },
      { call: h.serving },
      { act: 'TakeTray', anim: 'TakeTray', seconds: sec.take, face: k.oven.yaw, mode: 'fix', says: 'Ahh... PERFECT buns. Nice try, pests.' },
      { walk: k.mitts, speed: k.speed, snap: true, needs: k.mittsCarry, mode: 'return', again: 'My mitts go BACK.' },
      { act: 'HangMitts', anim: 'HangMitts', seconds: sec.hang, face: k.mitts.yaw, carry: '', mode: 'fix', says: 'Without my MITTS I would have burned my PAWS. Good thing they were RIGHT here.' },
      { call: h.served },
      { end: true, loop: k.after }
    ]
  }
}

/** What the pepper run asks of Pepper Sneeze (../chains/pepper.ts pepperHooks). */
export type PepperRunHooks = {
  wanted(): boolean
  lidLoose(): boolean
  panLoose(): boolean
  seasoning(): void
  sneezing(): void
  dropped(): void
  lidBack(): void
  rehook(): void
}

/**
 * Pepper Sneeze, at his prep-table stop:
 *  - lid loose: he grinds pepper, sneezes; pan loose too: the pan drops on his head (the hit); else he's blinded a
 *    few seconds (a blind act) and then tightens the lid
 *  - lid tight, pan loose: he sees it swinging and hooks it back
 * then: what to do next right here (the Pantry Avalanche's flour tin, if that's armed).
 */
export function pepperRun(k: {
  prep: Spot
  millFace: number
  panFace: number
  seconds: { grind: number; sneeze: number; blind: number; tighten: number; hook: number; bonked: number }
  chain: string
  loop?: { wp: number; pause: number }
  then?: () => Errand | Begin | undefined
  pepper: PepperRunHooks
  dropped?: () => void
}): Errand {
  const h = k.pepper
  const sec = k.seconds
  const here = (mode: string, again?: string): Walk => ({ walk: k.prep, snap: true, mode, again }) // he's already there
  const end: End = { end: true, loop: k.loop, then: k.then }
  return {
    id: 'pepper-run',
    wanted: h.wanted,
    dropped: k.dropped,
    steps: [
      here('season'),
      { branch: () => (h.lidLoose() ? 'season' : h.panLoose() ? 'rehook' : 'none') },
      { end: true },
      { label: 'season' },
      { call: h.seasoning },
      { act: 'Grind', anim: 'Grind', seconds: sec.grind, face: k.millFace, blind: true, mode: 'season', says: 'A little PEPPER on the special...' },
      { call: h.sneezing },
      { act: 'Sneeze', anim: 'Sneeze', seconds: sec.sneeze, face: k.millFace, blind: true, mode: 'sneeze', says: 'Ah... AH... AHHH... CHOOOO!!' },
      { branch: () => (h.panLoose() ? 'bonk' : 'blinded') },
      { end: true },
      { label: 'bonk' },
      { call: h.dropped },
      { hit: 'Bonked', anim: 'Bonked', seconds: sec.bonked, chain: k.chain, mode: 'bonked', says: 'CLANG!! OW! Who hung that PAN over my HEAD?!' },
      end,
      { label: 'blinded' },
      { act: 'RubEyes', anim: 'RubEyes', seconds: sec.blind, face: k.millFace, blind: true, mode: 'blinded', says: "My EYES! Pepper EVERYWHERE! I can't SEE!" },
      here('fix', 'My pepper mill...'), // somewhere for a resume to come back to (not the blind bit again)
      { call: h.lidBack },
      { act: 'TightenLid', anim: 'TightenLid', seconds: sec.tighten, face: k.millFace, mode: 'fix', says: 'And who loosened my LID?! Tsk.' },
      { act: 'Explain', anim: 'Fume', seconds: EXPLAIN_SECONDS, face: k.millFace, mode: 'fix', says: 'Lucky nothing heavy was hanging over my HEAD just now...' },
      end,
      { label: 'rehook' },
      here('fix', 'My PAN...'),
      { call: h.rehook },
      { act: 'HookBack', anim: 'HookBack', seconds: sec.hook, face: k.panFace, mode: 'fix', says: 'Why is my PAN swinging? Back on the hook!' },
      { act: 'Explain', anim: 'Fume', seconds: EXPLAIN_SECONDS, face: k.panFace, mode: 'fix', says: 'A swinging pan... good thing I am not SNEEZING under it.' },
      end,
      { label: 'none' },
      end
    ]
  }
}
