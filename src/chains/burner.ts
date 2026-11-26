// Hot Burner: salt into his soup -> next time he's at the range he tastes it and stomps off for milk (the milk run,
// ../chef/errands.ts) -> turn the knob while he's away -> he puts the milk down with his hand on the hot burner (a hit).
// Back before the knob is turned? He fixes the soup and the chain resets.
// The ONLY way it pays: salted, tasted, he leaves for milk ('fetching'), the knob turned while he's away ('hot'), and
// he sets the milk down on it (owner: "turning on the stove seems to always work"). Two older paths paid
// without that: salt + knob straight away made 'hot' before he'd tasted anything, and his range stop then had him
// "lean" on it with no milk run at all; and knob first then salt (flag KNOB_ON) turned the flame into an armed burner
// he walked past. Now any knob turn before he has left for milk is the flame mess.
// Knob first (or after the salt but before he leaves for milk): the flame burns (mess 'flame'); he sees it, turns it
// off with a grumble (the soup stays salted if it was), and then tastes the soup if it's salted.
// Wise to it (it paid) while the Walk-in Lock-in is still on and not wise: the soup is the only thing that sends him
// into the walk-in, so the salt still works (servesWhenWise) and he still goes for milk, but the knob answers "wise"
// and the milk run's burn arm can't pay (isHot is false once wise): he comes back and fixes the soup.
// After the burn (WISE_UP, nothing to serve): he turns the burner off and fixes his soup ('burner-tidy'), and the chain
// rests at 'salt' (flame off, shaker home).
import type { BurnerHooks, Spot } from '../chef/errands'
import { stationStop } from '../chef/loop'
import type { ChainDef, ChainView } from './types'

// Where he tastes the soup (his range stop), fetches milk (the walk-in), and stands to put it down.
export const RANGE_STOP = stationStop('range')
export const MILK_STOP = { x: 16, z: 16, yaw: 225 }
export const BURN_SPOT = { x: 52.6, z: 76.5, yaw: 0 } // his right hand lands on the burner by the knob
export const BURNER = {
  tasteSeconds: 2.2,
  milkSeconds: 1.5, // grabbing the jug in the walk-in
  burnSeconds: 3.4,
  resetSeconds: 10, // after the burn, until the salt is back (WISE_UP off, or still serving the walk-in)
  offSeconds: 1.2, // turning off a burner someone left on
  stirSeconds: 2.4 // after the burn: fixing the soup (the tidy)
}
export const MILK_JUG = 'Milk Jug'
const FLAME_AT: Spot = { x: 52.6, z: 85.4 } // the hot ring (Burner Knob + the ring offset in burner.draw.ts)

export const KNOB_ON = 1 // flags: unused (a knob turned early is the flame mess); kept for old states
const knobOn = (s: ChainView) => (s.flags & KNOB_ON) !== 0
const isOn = (s: ChainView) => s.step === 'hot' || s.step === 'burnt' || knobOn(s) || s.mess === 'flame'
const EARLY = ['salt', 'salted'] // a knob turned now is the flame mess, not the trap

export const burner: ChainDef = {
  id: 'burner',
  title: 'Hot Burner',
  goal: 'Burn his paws on his own stove', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [1, 0.42, 0.08], // orange: its glows and its tracker swatch
  syncId: 10,
  steps: ['salt', 'salted', 'fetching', 'hot', 'burnt'],
  props: ['Salt Shaker', 'Burner Knob'],
  // the salt is on the range's overshelf (base 24.6 m, 10 m over the line counter top): the usual 8 m reach can't touch it
  reach: { 'Salt Shaker': 12 },
  presses: [
    {
      prop: 'Salt Shaker',
      when: (s) => s.step === 'salt',
      to: 'salted',
      mess: (s) => s.mess, // salting doesn't put out a flame someone left burning: he still sees it
      hover: 'Push the salt into his soup',
      did: 'tipped the salt into the soup'
    },
    {
      prop: 'Burner Knob',
      when: (s) => s.step === 'fetching',
      to: 'hot',
      hover: 'Turn the burner on',
      did: 'turned the burner on'
    }
  ],
  wrong: [
    { prop: 'Burner Knob', when: (s) => EARLY.includes(s.step), mess: 'flame', did: 'turned the burner on before he left for milk' }
  ],
  messes: [
    {
      id: 'flame',
      at: FLAME_AT,
      seenFrom: RANGE_STOP,
      radius: 25,
      fix: {
        stand: BURN_SPOT,
        anim: 'TurnKnob',
        seconds: BURNER.offSeconds,
        walkSays: 'Hey! Is my burner ON?!',
        says: 'Who left THIS on?! Tsk... OFF.',
        explains: 'On while I am standing RIGHT here? I am not BLIND, pests.',
        again: 'Now... that BURNER!',
        after: 'range'
      },
      reset: (s) => ({ flags: s.flags & ~KNOB_ON }) // the flame goes out; salt in the soup stays in the soup
    }
  ],
  timers: [{ step: 'burnt', seconds: BURNER.resetSeconds }],
  stops: [
    // a flame burning when he gets to his range: off first (then, salted, he tastes: fixErrand's instead)
    { station: 'range', when: (s) => s.mess === 'flame', errand: 'flame-off' },
    { station: 'range', when: (s) => s.step === 'salted' && !s.mess, errand: 'milk-run' },
    // a milk run that got dropped picks back up (still owes the soup its milk; a burner turned on meanwhile stays on,
    // and only the milk going down on it pays)
    { station: 'range', when: (s) => s.step === 'fetching' || s.step === 'hot', errand: 'milk-run', at: 'fetch' }
  ],
  tidy: { when: (s) => s.step === 'burnt', errand: 'burner-tidy' },
  wise: { says: 'Ha! Not the BURNER trick again!' },
  servesWhenWise: { chains: ['walkin'], props: ['Salt Shaker'], hover: 'Salt the soup: he goes to the walk-in for milk', tracker: 'salt still works' },
  hints: (s) =>
    s.mess === 'flame'
      ? s.step === 'salted'
        ? [{ text: 'Too soon! He sees the flame and turns it off', now: true }, { text: 'Knob only once he has gone for milk' }]
        : [{ text: 'Flame on too soon! He will turn it off', now: true }, { text: 'Salt first; knob once he goes for milk' }]
      : s.step === 'salt'
        ? [{ text: 'Salt his soup (line: towel by the oven)', now: true }, { text: 'Knob once he leaves for milk (range)' }]
        : s.step === 'salted'
          ? [{ text: 'Salt in the soup', done: true }, { text: 'Wait for him to taste it...', now: true }, { text: 'Knob only once he goes for milk' }]
          : s.step === 'fetching'
            ? [{ text: 'Salt in the soup', done: true }, { text: "He's away: TURN THE KNOB! (range)", now: true }]
            : s.step === 'hot'
              ? [{ text: 'Burner is red hot', done: true }, { text: 'Wait for him to bring the milk back...', now: true }]
              : [{ text: 'YEOWW! Resetting{left}', done: true }],
  status: (prop, s) => {
    if (prop === 'Salt Shaker') return s.step !== 'salt' ? 'In the soup' : undefined
    if (isOn(s)) return 'On'
    return EARLY.includes(s.step) ? 'Too soon: wait till he goes for milk' : undefined
  },
  reaction: 'He burnt his hand on the stove!'
}

/** Drawing helpers shared with burner.draw.ts. */
export const burnerLook = { salted: (s: ChainView) => s.step !== 'salt', on: isOn }

/** What the chef's brain and the milk run ask about the Hot Burner. */
export function burnerHooks(c: { get(): ChainView; set(p: Partial<ChainView>, why: string): void; rearm(why: string): void }): BurnerHooks & {
  needsTaste(): boolean
  milkDropped(): void
  tidyOff(): void
  messy(): boolean
} {
  const step = () => c.get().step
  return {
    /** Salt is in the soup, he hasn't tasted it yet, and no flame is burning (he deals with that first). */
    needsTaste: () => step() === 'salted' && !c.get().mess,
    /** He tasted it: off for milk. The knob counts from now on. */
    tasted: () => {
      if (step() === 'salted') c.set({ step: 'fetching' }, 'he tasted it')
    },
    /** He still owes the soup some milk (e.g. after a chase interrupted the trip). */
    needsMilk: () => step() === 'fetching' || step() === 'hot',
    /** Hot (turned on while he was away for milk), and he's not wise to it yet. Only the milk run's return asks. */
    isHot: () => step() === 'hot' && !c.get().wise,
    burnt: () => c.set({ step: 'burnt' }, 'hand on the burner'),
    /** He got back before anyone turned the knob. */
    fixed: () => c.set({ step: 'salt', flags: 0 }, 'soup fixed'),
    /** He dropped the milk on the way back (frozen in the walk-in): the soup is still salted and wants tasting again.
     *  A burner turned on meanwhile is now just a flame left burning (the mess): he turns it off before he tastes. */
    milkDropped: () => {
      const v = c.get()
      if (v.step === 'fetching' || v.step === 'hot')
        c.set({ step: 'salted', flags: 0, mess: v.step === 'hot' ? 'flame' : v.mess }, 'he dropped the milk')
    },
    /** The tidy after the burn: flame off, soup fixed, shaker home (still wise). */
    tidyOff: () => {
      if (step() === 'burnt') c.rearm('he turned the burner off and fixed his soup')
    },
    messy: () => step() === 'burnt'
  }
}
