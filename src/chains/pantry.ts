// Pantry Avalanche (reworked, Goose-style: he has to have a reason to reach up):
//  1. tip his Flour Tin on the prep table (lid off, flour level down, a pile on the table)        -> 'empty'
//  2. at his prep-table stop he checks it ("OUT OF FLOUR?!") and stomps off to dry storage        -> 'fetching'
//  3. meanwhile, at the pantry shelves: all four Rack Cans to the edge and the Flour Sack hoisted to the top shelf
//     (any order, before or after the tin)
//  4. at dry storage (flourRun, ../chef/errands.ts):
//       sack up + all cans at the edge -> he reaches up, the cans come down on him (the hit)        -> 'fallen'
//       sack on the floor              -> he scoops flour from it, walks back, refills the tin       -> 'refilling' -> 'full'
//       sack up, not every can         -> reaches up safely, pushes the cans back, refills the tin  -> 'refilling' -> 'full'
//     (the shelf keeps what's left on it after a refill: the sack stays up; cans at the edge become the mess below)
// After the bonk (WISE_UP): he puts the shelf right and refills the tin (ChainDef.tidy), and it rests full and wise.
// Wrong order: cans pushed to the edge while the tin is still full = mess 'cans'. Seen from his dry-storage stop he
// pushes them back (the sack stays where it is). Tip the tin before he sees them and the mess is forgiven.
import type { PantryHooks } from '../chef/errands'
import { stationStop } from '../chef/loop'
import { yawDegrees } from '../chef/nav'
import type { ChainDef, ChainView, Line } from './types'

export const PANTRY_CANS = ['Rack Can 1', 'Rack Can 2', 'Rack Can 3', 'Rack Can 4']
export const FLOUR_UP = 1 << PANTRY_CANS.length // flags: bit per can pushed to the edge (bit 0 = Rack Can 1), then the flour
export const CANS = FLOUR_UP - 1
export const FLOUR_TIN = 'Flour Tin'
export const PANTRY = {
  checkSeconds: 2.5, // ReadEmpty at the tin (the clip is 2.46 s)
  scoopSeconds: 1.6, // flour out of the sack on the floor
  reachSeconds: 1.6, // reaching up before the cans come down (or before he gets it safely)
  pushSeconds: 1.8, // pushing the cans back (PushBack is 1.79 s)
  refillSeconds: 1.8,
  bonkedSeconds: 4,
  fixSeconds: 1.8, // pushing back cans someone put out too early
  resetSeconds: 12, // after the fall, until the cans, flour and tin are back
  speed: 1.2 // x his walk speed on the flour run
}
export const PREP_STOP = stationStop('prep table') // facing the tin
export const STORAGE_STOP = stationStop('dry storage') // facing the shelves
const SACK_AT = { x: 7, z: 70 } // the Flour Sack on the bottom shelf
export const SACK_FACE = yawDegrees(STORAGE_STOP, SACK_AT)
const CANS_AT = { x: 8, z: 56 } // the middle of the four cans on the top shelf

const BEFORE_HIS_TRIP = ['full', 'empty', 'fetching'] // the shelf can still be set up
const cansPushedBits = (s: ChainView) => s.flags & CANS
export const cansPushed = (s: ChainView) => PANTRY_CANS.filter((_, i) => (s.flags & (1 << i)) !== 0).length
export const flourUp = (s: ChainView) => (s.flags & FLOUR_UP) !== 0
export const tinEmpty = (s: ChainView) => s.step !== 'full'

function shelfLines(s: ChainView, now: boolean): Line[] {
  const cans = cansPushed(s)
  const n = PANTRY_CANS.length
  return [
    { text: `Cans to the edge (top shelf, rack towel) ${cans}/${n}`, done: cans === n, now: now && cans < n },
    { text: 'Hoist the flour sack (pantry, low shelf)', done: flourUp(s), now: now && !flourUp(s) }
  ]
}

export const pantry: ChainDef = {
  id: 'pantry',
  title: 'Pantry Avalanche',
  goal: 'Bury him in a pantry avalanche', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [0.65, 0.35, 1], // purple: its glows and its tracker swatch
  syncId: 12,
  steps: ['full', 'empty', 'fetching', 'refilling', 'fallen'],
  props: [...PANTRY_CANS, 'Flour Sack', FLOUR_TIN],
  presses: [
    { prop: FLOUR_TIN, when: (s) => s.step === 'full', to: 'empty', hover: 'Tip his flour tin over', did: 'tipped the flour tin over' },
    ...PANTRY_CANS.map((prop, i) => ({
      prop,
      when: (s: ChainView) => (s.step === 'empty' || s.step === 'fetching') && (s.flags & (1 << i)) === 0,
      to: (s: ChainView) => s.step,
      flag: 1 << i,
      hover: 'Push the can to the shelf edge',
      did: `pushed ${prop} to the edge`
    })),
    {
      prop: 'Flour Sack',
      when: (s) => BEFORE_HIS_TRIP.includes(s.step) && !flourUp(s),
      to: (s) => s.step,
      flag: FLOUR_UP,
      mess: (s) => s.mess, // hoisting the sack early is fine, and doesn't excuse cans put out early
      hover: 'Hoist his flour sack up to the top shelf',
      did: 'hoisted the flour onto the top shelf'
    }
  ],
  wrong: PANTRY_CANS.map((prop, i) => ({
    prop,
    when: (s: ChainView) => s.step === 'full' && (s.flags & (1 << i)) === 0,
    mess: 'cans',
    flag: 1 << i,
    did: `pushed ${prop} to the edge while the tin was still full`
  })),
  messes: [
    {
      id: 'cans',
      at: CANS_AT,
      seenFrom: STORAGE_STOP,
      radius: 25,
      fix: {
        stand: STORAGE_STOP,
        anim: 'PushBack',
        seconds: PANTRY.fixSeconds,
        walkSays: 'Hm? My CANS...',
        says: 'Who keeps moving my CANS?! Back you go!',
        explains: 'Why would I reach up there? My flour tin is FULL.',
        again: 'Now... those CANS.',
        after: 'dry storage'
      },
      reset: (s) => ({ flags: s.flags & ~CANS }) // the cans go back; the sack stays where it is
    }
  ],
  timers: [{ step: 'fallen', seconds: PANTRY.resetSeconds }],
  // after the bonk (WISE_UP): he puts the cans and the flour back on the shelves ('refilling': shelf tidy, tin still
  // empty), then refills his tin ('pantry-tidy'); the chain rests at 'full' (cans back, sack down, tin full), wise
  tidy: { when: (s) => s.step === 'fallen' || s.step === 'refilling', errand: 'pantry-tidy' },
  stops: [
    { station: 'prep table', when: (s) => s.step === 'empty', errand: 'flour-run' },
    // a flour run that got dropped picks back up from where the chain is
    { station: 'prep table', when: (s) => s.step === 'refilling', errand: 'flour-run', at: 'refill' },
    { station: 'prep table', when: (s) => s.step === 'fetching', errand: 'flour-run', at: 'fetch' },
    { station: 'dry storage', when: (s) => s.step === 'fetching', errand: 'flour-run', at: 'storage' }
  ],
  wise: { says: 'Cans on the edge again? I SEE them!' },
  hints: (s) => {
    const shelfSet = cansPushedBits(s) === CANS && flourUp(s)
    if (s.mess === 'cans')
      return [{ text: 'Cans out too soon! Tip the flour tin first', now: true }, { text: '(the tin: front prep table, its towel)' }, ...shelfLines(s, false)]
    switch (s.step) {
      case 'full':
        return [{ text: 'Tip his flour tin (front prep table, towel)', now: true }, ...shelfLines(s, false)]
      case 'empty':
        return [
          { text: 'Flour tin tipped over', done: true },
          ...shelfLines(s, true),
          { text: 'He checks the tin at the prep table...', now: shelfSet }
        ]
      case 'fetching':
        return [
          { text: "Out of flour! He's off to the pantry", done: true },
          ...(shelfSet ? [{ text: 'Trap set: let him reach up for it...', now: true }] : shelfLines(s, true))
        ]
      case 'refilling':
        return [{ text: 'Too slow! He got his flour...', done: true }, { text: 'Tip the tin again once he refills it' }]
      default:
        return [{ text: 'BONK! Resetting{left}', done: true }]
    }
  },
  status: (prop, s) => {
    if (prop === FLOUR_TIN) return s.step === 'refilling' ? 'Empty (he is bringing flour back)' : "Empty! He'll be wanting his flour..."
    if (s.step === 'fallen') return prop === 'Flour Sack' ? 'Split on the floor (resetting{left})' : 'Rolling round the floor (resetting{left})'
    if (prop === 'Flour Sack') return flourUp(s) ? 'Up on the top shelf' : 'Too late: he has his flour'
    const i = PANTRY_CANS.indexOf(prop)
    if ((s.flags & (1 << i)) !== 0) return 'Teetering on the edge'
    if (s.step === 'full') return 'Push it to the edge (too soon! Tip his flour tin first)'
    return 'Too late: he has his flour'
  },
  reaction: 'The pantry came down on his head!'
}

/** What the chef's brain and the flour run ask about the Pantry Avalanche. */
export function pantryHooks(c: { get(): ChainView; set(p: Partial<ChainView>, why: string): void }): PantryHooks {
  const v = () => c.get()
  return {
    needsFlour: () => ['empty', 'fetching', 'refilling'].includes(v().step),
    checked: () => {
      if (v().step === 'empty') c.set({ step: 'fetching' }, 'he found the tin empty')
    },
    sackUp: () => flourUp(v()),
    allCans: () => cansPushedBits(v()) === CANS,
    fall: () => c.set({ step: 'fallen' }, 'he reached up'),
    gotFlour: () => {
      if (v().step === 'fetching') c.set({ step: 'refilling' }, 'he got his flour')
    },
    pushBack: () => c.set({ flags: v().flags & ~CANS }, 'he pushed the cans back'),
    refilled: () => {
      if (v().step === 'refilling') c.set({ step: 'full', mess: cansPushedBits(v()) ? 'cans' : '' }, 'he refilled the tin')
    }
  }
}
