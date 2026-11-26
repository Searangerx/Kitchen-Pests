// Sink Flood: plug the drain -> turn the tap -> the basin fills -> it runs over -> water
// spreads on the floor. The water alone doesn't hurt him any more: he slips (the hit) only if he walks INTO it
//  (a) carrying the dirty plate stack (his view is blocked), or
//  (b) running in a chase (the chased player gets away).
// The plates: a player rings up the Dirty Plate Stack on the pass; at his next pass stop (or straight away if the bell
// brings him to the pass) he picks it up and carries it to the dish pit, blind (carryRun, ../chef/errands.ts). Water
// on the way: he slips, the stack smashes (Plate Shards) and it's a hit. Dry: he sets it down by the sink and it finds
// its way back to the pass after a while.
// The mop: in routine with empty hands, the puddle in his sight cone sends him for the Mop by the walk-in (toolChore);
// he mops (the water shrinks away), turns the tap off, pulls the plug out (the chain is back at 'plug'), and puts
// the mop back. That long trip is itself an opportunity.
// The plug (was a sponge that slid itself into the drain; owner: "replace the scrub brush with an actual
// sink plug... experiment with the player physically carrying the plug to the sink rather than it just flying there"):
// press the Sink Plug where it lives and it's in your hands (ChainView.holder: your wallet; every client draws it on
// your head, ../carried.ts), carry it to the dish sink and press the sink to drop it in the drain. One carrier at a
// time; it goes back where it lives if you take longer than carrySeconds, the chef catches you, you leave, or you
// put it back yourself by pressing F while carrying it.
// Tap first: water runs straight down the open drain (mess 'tap'); if he sees it he turns it off and the chain is
// back at 'plug' (a plug in someone's hands stays there). Get the plug in before he notices and the basin starts
// filling at once.
// flags: the plate stack (PLATES_*), kept through re-arms except BROKEN (the shards go with the 'spent' reset).
// After the slip (WISE_UP, owner: "he never turns off the tap or cleans up the mess"): the chain used to sit
// at 'spent' for the rest of the fight (water on the floor, tap running, plug in, shards everywhere; its re-arm timer
// is skipped once he's wise). Now, back on his feet, he does the mop run on it (ChainDef.tidy): fetches the mop, mops,
// turns the tap off, pulls the plug out; the re-arm sweeps the shards and the stack grows back on the pass, and the
// chain rests at 'plug', dry and wise.
import { stationStop } from '../chef/loop'
import { yawDegrees } from '../chef/nav'
import type { ChainDef, ChainView, Line } from './types'

// Step timing, shared by the server (which runs the clock) and flood.draw.ts, so the drawing matches.
export const FLOOD_TIMING = {
  fillSeconds: 10, // how long the basin takes to fill once the tap is on
  overflowSeconds: 2.5, // time for the sheet of water to run down the counter front
  spreadSeconds: 8, // time for the floor water to reach full size
  startSize: 0.12, // fraction of full size when the water first reaches the floor
  baseRadius: 7, // metres: the puddle model's radius at scale 1
  slack: 0, // metres added to the water's radius for his feet (0: the hazard is the water you can see)
  resetSeconds: 12, // after the chef slips, how long until the chain can be run again
  offSeconds: 1.2, // turning off a tap someone left running
  mopSeconds: 4, // mopping the floor ('Mop'); the water shrinks away over this
  plugSeconds: 1.2, // pulling the plug out of the drain
  carrySeconds: 45, // a player may carry the plug this long before it goes back to where it lives
  grabMopSeconds: 1.2,
  stowMopSeconds: 1
  // (no safety re-arm while he mops: it hid a resume bug. The mop run re-runs each job's start on a resume, and a
  // mop run dropped half done pulls the plug out itself: floodHooks.mopDropped)
}
export const PLATES = {
  pickSeconds: 1.2,
  dropSeconds: 1.2,
  backSeconds: 20, // set down at the dish pit: back on the pass after this long
  // (no carried safety timer: a plate run dropped half way puts the stack back on the pass, floodHooks.platesDropped)
  carrySpeed: 0.85 // x his walk speed: he can't see where he's going
}
// flags
export const PLATES_RUNG = 1 // rung up, wobbling on the pass, waiting for him
export const PLATES_CARRIED = 2 // in his hands (clients hide the stack on the pass and draw it at his palm)
export const PLATES_DOWN = 4 // set down by the sink
export const PLATES_BROKEN = 8 // smashed on the floor (cleared with the 'spent' reset)
const PLATES_ANY = PLATES_RUNG | PLATES_CARRIED | PLATES_DOWN | PLATES_BROKEN
// what he carries (ChefState.carrying; ../chef/carry.ts says how each is drawn)
export const MOP = 'mop'
export const PLATES_CARRY = 'plates'
export const PLATE_STACK = 'Dirty Plate Stack'
export const SINK_PLUG = 'Sink Plug' // the piece players pick up and carry
export const DISH_SINK = 'Dish Sink' // ...and where they drop it: a press anywhere on the sink

export const DISH_PIT = stationStop('dish pit') // his dish-pit stop, facing the sink
export const WATER_AT = { x: 109.5, z: 41.5 } // the "Flood Water" piece (the server reads the real one)
const MOP_AT = { x: 6, z: 27 } // the "Mop" leaning by the walk-in
// Round the free end of the walk-in door (the door now stands open along z 20-21.5 at rest, so the old
// stop at (9, 20) was inside it). Further from the mop (11 m): he leans over the crates for it.
export const MOP_STOP = { x: 17, z: 25, yaw: yawDegrees({ x: 17, z: 25 }, MOP_AT) }
export const MOP_WORK = { x: DISH_PIT.x, z: DISH_PIT.z, yaw: yawDegrees(DISH_PIT, WATER_AT) } // mopping, facing the puddle
export const PLATE_STOP = { x: 41, z: 18, yaw: 180 } // front aisle, facing the stack on the pass (41, 14.4, 7)

const WET = ['flooding', 'spent', 'mopping'] // water on the floor ('spent': after the slip)
/** Steps with the tap running (the hover, and ../sfx.ts's tap loop). */
export const RUNNING = ['filling', 'spilling', 'flooding', 'spent', 'mopping']
const has = (s: ChainView, bit: number) => (s.flags & bit) !== 0

function plateLine(s: ChainView, now: boolean): Line {
  if (has(s, PLATES_CARRIED)) return { text: "He's carrying plates: he can't see!", now: true }
  if (has(s, PLATES_RUNG)) return { text: 'Dishes rung up: he takes them at the pass', done: true }
  if (has(s, PLATES_DOWN)) return { text: 'Plates soaking by the sink (back soon)' }
  if (has(s, PLATES_BROKEN)) return { text: 'CRASH! Plates everywhere', done: true }
  return { text: 'Ring up the dirty plates (pass counter)', now }
}

export const flood: ChainDef = {
  id: 'flood',
  title: 'Sink Flood',
  goal: 'Make him slip on a flooded floor', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [0.2, 0.35, 1], // deep blue: its glows and its tracker swatch
  syncId: 11,
  // order matters to flood.draw.ts: it draws forward through these ('spent' draws nothing, so a slip mid-flood or
  // a mop after the flood both go forward)
  steps: ['plug', 'tap', 'filling', 'spilling', 'flooding', 'spent', 'mopping', 'mopped'],
  keep: PLATES_RUNG | PLATES_CARRIED | PLATES_DOWN,
  props: [SINK_PLUG, DISH_SINK, 'Dish Tap', PLATE_STACK],
  carry: { prop: SINK_PLUG, seconds: FLOOD_TIMING.carrySeconds, lost: 'You lost the sink plug: it is back where you found it', back: 'You put the sink plug back' },
  reach: { [DISH_SINK]: 10 }, // (the drain is 2 m down in the basin: pressable from anywhere along the sink's edge)
  presses: [
    {
      prop: SINK_PLUG,
      when: (s) => s.step === 'plug',
      take: true,
      to: (s) => s.step,
      mess: (s) => s.mess, // picking it up does nothing about a tap left running
      hover: 'Pick up the sink plug',
      did: 'picked up the sink plug'
    },
    {
      prop: DISH_SINK,
      when: (s) => s.step === 'plug',
      by: 'holder',
      to: (s) => (s.mess === 'tap' ? 'filling' : 'tap'),
      hover: 'Drop the plug in the drain',
      did: 'dropped the plug in the drain'
    },
    { prop: 'Dish Tap', when: (s) => s.step === 'tap', to: 'filling', hover: 'Turn on the tap', did: 'turned the tap on' },
    {
      prop: PLATE_STACK,
      when: (s) => (s.flags & PLATES_ANY) === 0,
      to: (s) => s.step,
      flag: PLATES_RUNG,
      mess: (s) => s.mess, // the plates have nothing to do with a tap left running
      hover: 'Ring up the dirty dishes (he carries them to the sink)',
      did: 'rang up the dirty dishes'
    }
  ],
  wrong: [{ prop: 'Dish Tap', when: (s) => s.step === 'plug', mess: 'tap', did: 'turned the tap on over an open drain' }],
  messes: [
    {
      id: 'tap',
      at: { x: 122.1, z: 41 }, // the Tap Stream
      seenFrom: DISH_PIT,
      radius: 25,
      fix: {
        stand: DISH_PIT,
        anim: 'TurnKnob',
        seconds: FLOOD_TIMING.offSeconds,
        walkSays: 'Is that my TAP running?!',
        says: 'Tsk! Wasting my WATER...',
        explains: 'A running tap does nothing with my drain wide OPEN. Silly pests.',
        again: 'Now, that TAP...',
        after: 'dish pit'
      }
    }
  ],
  timers: [
    { step: 'filling', seconds: FLOOD_TIMING.fillSeconds, to: 'spilling' },
    { step: 'spilling', seconds: FLOOD_TIMING.overflowSeconds, to: 'flooding' },
    { step: 'spent', seconds: FLOOD_TIMING.resetSeconds }
  ],
  flagTimers: [{ flag: PLATES_DOWN, seconds: PLATES.backSeconds }],
  stops: [{ station: 'pass', when: (s) => has(s, PLATES_RUNG) && !has(s, PLATES_CARRIED), errand: 'plate-run' }],
  chores: [{ id: 'puddle', when: (s) => s.step === 'flooding', at: WATER_AT, seenFrom: WATER_AT, radius: 40, errand: 'mop-run' }],
  // after the slip (wise): the mop run, as an angry clean-up ('mopped': slipped while mopping, the plug still in)
  tidy: { when: (s) => s.step === 'spent' || s.step === 'mopped', errand: 'mop-run' },
  hazard: {
    piece: 'Flood Water',
    fallback: { x: WATER_AT.x, z: WATER_AT.z, scale: 1 },
    radius: (s, age, scale) => floodRadius(s, age, scale),
    trips: (c) => c.carrying === PLATES_CARRY || c.mode === 'chase',
    // a chase slip while he's mopping (the water still shrinking): the floor is done, he finishes the job after
    slipped: (s, carrying) =>
      carrying === PLATES_CARRY
        ? { step: s.step === 'mopping' ? 'mopped' : 'spent', flags: (s.flags & ~(PLATES_RUNG | PLATES_CARRIED)) | PLATES_BROKEN }
        : { step: s.step === 'mopping' ? 'mopped' : 'spent' },
    breaks: (carrying) => carrying === PLATES_CARRY,
    says: (carrying) => (carrying === PLATES_CARRY ? 'WHOA-- MY PLATES!! WHO FLOODED MY FLOOR?!' : 'WHOA-- WHO LEFT THE TAP ON?!')
  },
  wise: { says: 'A wet floor? Not THIS time!' },
  hints: (s, _other, me) => {
    const mine = !!s.holder && s.holder === me
    if (s.mess === 'tap')
      return [
        { text: mine ? 'Tap on, drain open! Drop the plug in, quick!' : s.holder ? 'Tap on, drain open! The plug is on its way...' : 'Tap on, drain open! Fetch the plug, quick!', now: true },
        plateLine(s, false)
      ]
    switch (s.step) {
      case 'plug':
        if (mine) return [{ text: 'You have the plug: drop it in the sink', now: true }, { text: '(F puts it back)' }, { text: 'Then turn on the tap (dish pit)' }, plateLine(s, false)]
        if (s.holder) return [{ text: 'A pest is carrying the plug to the sink', done: true }, { text: 'Then turn on the tap (dish pit)', now: true }, plateLine(s, false)]
        return [{ text: 'Carry the plug to the sink (dishwasher steam)', now: true }, { text: 'Then turn on the tap (dish pit)' }, plateLine(s, false)]
      case 'tap':
        return [{ text: 'Sink plugged', done: true }, { text: 'Turn on the tap (dish pit)', now: true }, plateLine(s, false)]
      case 'filling':
      case 'spilling':
        return [{ text: 'Tap running: the sink is overflowing...', done: true }, plateLine(s, true)]
      case 'flooding':
        return [
          { text: 'The floor is flooded', done: true },
          plateLine(s, true),
          { text: '...or lead him through it in a chase', now: true },
          { text: "If he spots it he'll fetch his mop" }
        ]
      case 'mopping':
      case 'mopped':
        return [{ text: "He's mopping up: busy for a bit!", now: true }, plateLine(s, false)]
      default:
        return [{ text: 'SPLAT! Resetting{left}', done: true }]
    }
  },
  status: (prop, s, me) => {
    if (prop === SINK_PLUG) return s.step !== 'plug' ? 'Stuck in the drain' : s.holder ? (s.holder === me ? 'You have it: take it to the sink' : 'Someone is carrying it') : undefined
    if (prop === DISH_SINK) {
      if (s.step !== 'plug') return 'Plugged'
      if (s.holder) return s.holder === me ? undefined : 'The plug is on its way'
      return 'Bring the sink plug here'
    }
    if (prop === 'Dish Tap') return s.mess === 'tap' || RUNNING.includes(s.step) ? 'Running' : undefined
    if (has(s, PLATES_RUNG)) return 'Rung up: he fetches them at his pass stop'
    if (has(s, PLATES_DOWN)) return 'Soaking by the sink'
    if (has(s, PLATES_BROKEN)) return 'Smashed to bits!'
    return undefined
  },
  reaction: 'He slipped in the flood!'
}

/** How far the floor water reaches (with slack for his feet), 0 when the floor is dry. */
export function floodRadius(s: ChainView, age: number, scale: number) {
  const full = FLOOD_TIMING.baseRadius * scale
  if (s.step === 'flooding') {
    const grown = Math.min(1, age / FLOOD_TIMING.spreadSeconds)
    return full * (FLOOD_TIMING.startSize + (1 - FLOOD_TIMING.startSize) * grown) + FLOOD_TIMING.slack
  }
  if (s.step === 'mopping' && age < FLOOD_TIMING.mopSeconds) return full * (1 - age / FLOOD_TIMING.mopSeconds) + FLOOD_TIMING.slack
  return 0
}

/** What the chef's brain, the mop and the plate run ask about the Sink Flood. */
export function floodHooks(c: {
  get(): ChainView
  set(p: Partial<ChainView>, why: string): void
  rearm(why: string): void
  hold(seconds: number): void
}) {
  const v = () => c.get()
  const step = () => v().step
  return {
    wet: () => WET.includes(step()),
    /** Mop job: he starts mopping (the water shrinks away). */
    mopping: () => {
      if (step() === 'flooding' || step() === 'spent') c.set({ step: 'mopping' }, 'he mops the floor')
    },
    floorDry: () => !WET.includes(step()),
    tapOff: () => {
      if (WET.includes(step())) c.set({ step: 'mopped' }, 'he turned the tap off')
    },
    tapIsOff: () => !WET.includes(step()),
    /** He pulls the plug out: the chain is back at its start (the plates keep their place). */
    unplug: () => {
      if (WET.includes(step()) || step() === 'mopped') {
        c.rearm('he pulled the plug out')
        c.hold(FLOOD_TIMING.plugSeconds)
      }
    },
    plugged: () => WET.includes(step()) || step() === 'mopped',
    platesWanted: () => has(v(), PLATES_RUNG) || has(v(), PLATES_CARRIED),
    picked: () => {
      if (has(v(), PLATES_RUNG)) c.set({ flags: (v().flags & ~PLATES_RUNG) | PLATES_CARRIED }, 'he picked up the plates')
    },
    dropped: () => {
      if (has(v(), PLATES_CARRIED)) c.set({ flags: (v().flags & ~PLATES_CARRIED) | PLATES_DOWN }, 'he set the plates down by the sink')
    },
    /** The plate run was dropped half way (time up, a reset): the stack is back on the pass, still rung up. */
    platesDropped: () => {
      if (has(v(), PLATES_CARRIED)) c.set({ flags: (v().flags & ~PLATES_CARRIED) | PLATES_RUNG }, 'plate run dropped: the stack is back on the pass')
    },
    /** The mop run was dropped half done: the plug comes out (the chain is back at its start). */
    mopDropped: () => {
      if (step() === 'mopping' || step() === 'mopped') c.rearm('mop run dropped: plug out')
    }
  }
}
export type FloodHooks = ReturnType<typeof floodHooks>
