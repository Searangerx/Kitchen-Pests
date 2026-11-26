// Trap chains as data. Each chain's rules live in ./<id>.ts, read by the server (../traps-server.ts
// through ./rules.ts) and by every client (../traps.ts, ../ui.tsx); its visuals in ./<id>.draw.ts. Plain code, no
// engine imports, so the rules can be simulated outside the scene.
// The brain (../chef/server.ts) reads four hooks from a chain, all generic (../chef/chain-errands.ts builds the trips):
//   stops   - when he arrives at a station on his loop (or a lure leaves him at one), start one of the chain's errands
//   chores  - like a mess: he notices something on his rounds and goes off on one of the chain's errands
//   hazard  - something on the floor he slips in (a hit) when he walks into it in the wrong state
//   messes  - an out-of-order press he notices and puts right
//   summon  - a state that calls him over like a lure (the oven timer ringing)
// A chain can be off for a fight (../chains/trap-set.ts picks which are on): off chains ignore presses, never glow,
// start nothing and aren't listed.
import type { FixTrip, Spot } from '../chef/errands'

/** What ChainState syncs, minus seq. Every client draws from this alone, so late joiners see the same picture.
 *  holder: the wallet (lower case) of the player carrying the chain's hand-carried prop (ChainDef.carry), '' no one. */
export type ChainView = { step: string; flags: number; mess: string; wise: boolean; off?: boolean; holder?: string }

export type Line = { text: string; done?: boolean; now?: boolean }

/** A right-order press: advances the chain (and puts right any mess it was waiting on). */
export type Press = {
  prop: string
  when(s: ChainView): boolean
  to: string | ((s: ChainView) => string) // a function sees the flags after this press
  flag?: number | ((s: ChainView) => number) // bits this press sets
  mess?: (s: ChainView) => string // the mess after this press (sees the new flags and step); cleared if left out
  // Hand-carried props (the sink plug; ChainDef.carry):
  take?: boolean // picking the prop up: whoever presses becomes the chain's holder (never while someone holds it)
  by?: 'holder' // only the player carrying the prop can make this press; it puts the prop down (no holder after)
  hover: string // what pressing it does (also the hover text while it's the next step)
  did: string // for the server log
}

/** An out-of-order press that leaves a visible mess (and may set bits: something did move, just too early). A
 *  wrong press that sets a bit not yet set still lands while its own mess is showing. */
export type Wrong = { prop: string; when(s: ChainView): boolean; mess: string; flag?: number; did: string }

/** How he notices a mess (in routine, near seenFrom, with `at` in his sight cone) and fixes it. reset: the chain
 *  after the fix (default: back to its first step). */
export type Mess = { id: string; at: Spot; seenFrom: Spot; radius: number; fix: FixTrip; reset?: (s: ChainView) => Partial<ChainView> }

/** After this long on a step, move on to `to`; no `to` re-arms the chain (skipped once he's wise to it). */
export type Timer = { step: string; seconds: number; to?: string }
/** After these bits have been set this long, clear them (a prop wanders back to where it lives). */
export type FlagTimer = { flag: number; seconds: number }

/** Arriving at a CHEF_LOOP station (routine, or the end of a lure that leaves him there) while `when` holds: start
 *  the brain's errand of that name (../chef/chain-errands.ts), at a label if given; quiet: no opening line. */
export type Stop = { station: string; when(s: ChainView): boolean; errand: string; at?: string; quiet?: boolean }

/** Something he notices on his rounds (same maths as a mess: near seenFrom, `at` in his cone, hands empty) and
 *  deals with on an errand of that name. */
export type Chore = { id: string; when(s: ChainView): boolean; at: Spot; seenFrom: Spot; radius: number; errand: string }

/** While `when` holds the chain calls him over like a lure (answered from routine, or off an errand that yields): the
 *  brain starts the errand of that name, at a label if given. The errand must move the chain on at once (its first
 *  step), or he'd be called again. */
export type Summon = { when(s: ChainView): boolean; errand: string; at?: string }

/** After it paid, with WISE_UP on, a chain never re-arms by itself: while `when` holds (the mess the hit left: the flood,
 *  the flame, the cans on the floor...) and he's free, he goes and cleans it up on the errand of that name, which leaves
 *  the chain at a tidy resting step (its first step, still wise). Nothing to do with sight: he knows what he's just been
 *  through. Clients draw the tidy picture from the step alone, so late joiners see it too. */
export type Tidy = { when(s: ChainView): boolean; errand: string }

/** A floor hazard: a circle round a scene piece. He slips (a hit for this chain) the moment he walks into it while
 *  trips() holds; already standing in it doesn't count. */
export type Hazard = {
  piece: string // its centre and scale come from this scene piece (fallback if it's missing)
  fallback: { x: number; z: number; scale: number }
  radius(s: ChainView, age: number, scale: number): number // metres; 0 = nothing there
  trips(c: { carrying: string; mode: string }): boolean
  slipped(s: ChainView, carrying: string): Partial<ChainView> // the chain after he slips
  breaks?(carrying: string): boolean // what he's carrying is destroyed in the slip (his hands are empty after)
  says(carrying: string): string
}

export type ChainDef = {
  id: string
  title: string
  // The tracker shows the goal, not the steps (2026-11-25 playtest: players skipped the step-by-step text and didn't
  // think the traps through): steps appear only once they're done. colour: RGB 0-1, this trap's glow colour.
  goal: string
  colour: [number, number, number]
  syncId: number
  steps: string[] // the first is where the chain starts and re-arms to
  keep?: number // flag bits a re-arm leaves alone (a new fight still clears everything)
  props: string[] // Creator Hub piece names players press
  presses: Press[]
  wrong: Wrong[]
  messes: Mess[]
  timers: Timer[]
  flagTimers?: FlagTimer[]
  stops?: Stop[]
  chores?: Chore[]
  summon?: Summon
  tidy?: Tidy
  hazard?: Hazard
  needs?: string[] // chains this one can't work without: the trap set only picks it with them
  // A prop players carry by hand to where it's used (a `take` press picks it up, a `by: 'holder'` press puts it down).
  // seconds: carried longer than this it goes back to where it lives; lost: the toast its carrier then gets. It also
  // goes home if its carrier is caught or leaves (../traps-server.ts). Drawn on the carrier by ../carried.ts.
  // back: the toast when they put it back themselves (F, ../carried.ts).
  carry?: { prop: string; seconds: number; lost: string; back: string }
  wise: { says: string } // his line when someone tries it again after he's wise to it
  // Once he's wise to this chain it keeps running for these chains while any of them is on and not wise yet (their
  // trap goes through this one: the Hot Burner's soup is the only thing that sends him into the walk-in). Presses on
  // `props` still work (hover: what they do now), its re-arm timers and stops still run; it can never pay again
  // (its hooks see to that). Every other prop of it answers "wise". See servesNow in ./index.ts.
  servesWhenWise?: { chains: string[]; props: string[]; hover?: string; tracker?: string } // tracker: the wise line's note
  reach?: Record<string, number> // per prop: how close a player must be to press it (../traps.ts REACH if left out)
  // me: the wallet of the player looking (clients), so a carried prop's lines can tell "you" from "someone"
  hints(s: ChainView, other?: (id: string) => ChainView | undefined, me?: string): Line[] // tracker lines (other: another chain's view)
  status?(prop: string, s: ChainView, me?: string): string | undefined // hover text when the prop isn't the next step
  reaction: string // the hit toast
}
