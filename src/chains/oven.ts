// Oven Mitts:
//  1. drag his Oven Mitts into the Dish Sink (flag MITTS_HIDDEN)
//  2. wind the Oven Timer: it ticks ~8 s ('ticking'), then rings ('ringing')
//  3. the ring calls him over like a lure (ChainDef.summon -> 'oven-run', ../chef/errands.ts ovenRun): "My BUNS!" He
//     comes to his mitts' spot, looks for them ("Where are my MITTS?!"), gives up and grabs the Oven Tray bare-handed:
//     the hit ('burnt'; the tray clatters out)
// Wrong order: timer wound with the mitts still there (and not hidden before he gets there): he puts them on, takes
// the tray out safely ("PERFECT buns"), hangs them back; tray and timer reset ('wearing' -> 'serving' -> 'idle').
// Mitts hidden but the timer never wound: on his rounds by the dish pit he spots them in the sink (a chore,
// 'mitts-back') and carries them back to the line ('returning'), re-arming the chain.
// Hiding the mitts still counts while the timer ticks or rings, up to the moment he checks for them (Goose-style).
// After the hit (WISE_UP): he puts the tray back and fetches his mitts from the sink (ChainDef.tidy); rests at 'idle'.
import { yawDegrees } from '../chef/nav'
import { stationStop } from '../chef/loop'
import type { ChainDef, ChainView } from './types'

export const OVEN = {
  tickSeconds: 8,
  searchSeconds: 2.5, // looking round for his mitts
  mittsOnSeconds: 1.2,
  takeSeconds: 2, // taking the tray out with his mitts on
  hangSeconds: 1.2,
  burnSeconds: 3.6, // the hit
  fishSeconds: 1.4, // fishing the mitts out of the sink
  speed: 1.25, // x his walk speed: the buns!
  ringSeconds: 45, // ringing with nobody answering (he's busy for ages): it winds down, mitts stay where they are
  safetySeconds: 60, // a trip step with nobody finishing it (shouldn't happen): back to idle / re-armed
  resetSeconds: 12 // after the hit, until the tray, timer and mitts are back
}
export const OVEN_MITTS = 'Oven Mitts'
export const OVEN_TIMER = 'Oven Timer'
export const OVEN_TRAY = 'Oven Tray'
export const MITTS_CARRY = 'oven mitts' // what he carries (../chef/carry.ts)
export const MITTS_HIDDEN = 1 // flags: the mitts are in the sink

const MITTS_AT = { x: 76.2, z: 84.8 } // the Oven Mitts on the line counter (front right of the strip by the range)
// range aisle, facing them, as close as the nav grid lets him stand (z 76.5 is the last walkable cell in front of the
// line counter; was (74, 75), 15 m off)
export const MITTS_STOP = { x: 76.2, z: 76.5, yaw: yawDegrees({ x: 76.2, z: 76.5 }, MITTS_AT) }
export const OVEN_STOP = { x: 36, z: 75, yaw: 0 } // range aisle, facing the Oven Tray (36, 14.4, 83)
export const SINK_AT = { x: 121.2, z: 46.5 } // the mitts in the Dish Sink's back basin
export const DISH_PIT_STOP = stationStop('dish pit')

const hidden = (s: ChainView) => (s.flags & MITTS_HIDDEN) !== 0
const HIDEABLE = ['idle', 'ticking', 'ringing', 'answering'] // before he checks for them
export const ovenLook = { hidden }

export const oven: ChainDef = {
  id: 'oven',
  title: 'Oven Mitts',
  goal: 'Make him grab the hot tray bare-pawed', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [1, 0.3, 0.7], // pink: its glows and its tracker swatch
  syncId: 13,
  steps: ['idle', 'ticking', 'ringing', 'answering', 'wearing', 'serving', 'burnt', 'returning'],
  props: [OVEN_MITTS, OVEN_TIMER],
  presses: [
    {
      prop: OVEN_MITTS,
      when: (s) => HIDEABLE.includes(s.step) && !hidden(s),
      to: (s) => s.step,
      flag: MITTS_HIDDEN,
      hover: 'Drag his oven mitts into the sink',
      did: 'dragged the oven mitts into the sink'
    },
    { prop: OVEN_TIMER, when: (s) => s.step === 'idle', to: 'ticking', hover: 'Wind the oven timer (it rings in 8 s)', did: 'wound the oven timer' }
  ],
  wrong: [],
  messes: [],
  timers: [
    { step: 'ticking', seconds: OVEN.tickSeconds, to: 'ringing' },
    { step: 'ringing', seconds: OVEN.ringSeconds, to: 'idle' },
    { step: 'answering', seconds: OVEN.safetySeconds, to: 'idle' },
    { step: 'wearing', seconds: OVEN.safetySeconds },
    { step: 'serving', seconds: OVEN.safetySeconds },
    { step: 'returning', seconds: OVEN.safetySeconds },
    { step: 'burnt', seconds: OVEN.resetSeconds }
  ],
  summon: { when: (s) => s.step === 'ringing', errand: 'oven-run' },
  // after the hit (WISE_UP): tray back in the oven, then the mitts fished out of the sink and hung back
  // ('oven-tidy'); the chain rests at 'idle', mitts home, wise. ('idle' with the mitts hidden while wise = half done.)
  tidy: { when: (s) => s.step === 'burnt' || (s.step === 'idle' && hidden(s)), errand: 'oven-tidy' },
  chores: [{ id: 'mitts', when: (s) => s.step === 'idle' && hidden(s), at: SINK_AT, seenFrom: DISH_PIT_STOP, radius: 25, errand: 'mitts-back' }],
  wise: { says: 'My mitts stay on my PAWS now!' },
  hints: (s) => {
    switch (s.step) {
      case 'idle':
        return hidden(s)
          ? [
              { text: 'Mitts hidden in the sink', done: true },
              { text: 'Wind the oven timer (line, left of the oven)', now: true },
              { text: "Hurry: he'll spot them from the dish pit" }
            ]
          : [{ text: 'Mitts into the sink (line: towel by oven)', now: true }, { text: 'Then wind the timer (left of the oven)' }]
      case 'ticking':
        return hidden(s)
          ? [{ text: 'Mitts hidden', done: true }, { text: 'Timer ticking: rings{left}', done: true }, { text: 'Hide! He comes running when it rings', now: true }]
          : [{ text: 'Timer ticking: rings{left}', done: true }, { text: 'Too soon! Mitts into the sink, QUICK', now: true }]
      case 'ringing':
      case 'answering':
        return hidden(s)
          ? [{ text: 'RING! He is coming for his buns', done: true }, { text: 'No mitts... let him grab the tray!', now: true }]
          : [{ text: 'RING! He is coming for his buns', done: true }, { text: 'Hide the mitts before he gets there!', now: true }]
      case 'wearing':
      case 'serving':
        return [{ text: 'He found his mitts: safe this time', done: true }, { text: 'Hide the mitts BEFORE the timer rings' }]
      case 'returning':
        return [{ text: 'He found his mitts in the sink', done: true }, { text: 'He is taking them back to the line' }]
      default:
        return [{ text: 'HOT HOT HOT! Resetting{left}', done: true }]
    }
  },
  status: (prop, s) => {
    if (prop === OVEN_MITTS) {
      if (s.step === 'wearing' || s.step === 'serving') return 'On his paws'
      if (s.step === 'returning') return 'He has them'
      if (s.step === 'burnt') return 'Soggy in the sink (resetting{left})'
      return hidden(s) ? 'In the sink' : undefined
    }
    if (s.step === 'ticking') return 'Ticking: rings{left}'
    if (s.step === 'ringing' || s.step === 'answering') return 'RINGING!'
    if (s.step === 'burnt') return 'Rung (resetting{left})'
    if (s.step !== 'idle') return 'Rung'
    return undefined
  },
  reaction: 'He grabbed the hot tray bare-handed!'
}

/** What the oven run and the mitts chore ask about Oven Mitts. */
export function ovenHooks(c: { get(): ChainView; set(p: Partial<ChainView>, why: string): void; rearm(why: string): void }) {
  const v = () => c.get()
  const step = () => v().step
  return {
    answer: () => {
      if (step() === 'ringing') c.set({ step: 'answering' }, 'he heads for his buns')
    },
    runWanted: () => ['answering', 'wearing', 'serving'].includes(step()),
    mittsHidden: () => hidden(v()),
    wearing: () => {
      if (step() === 'answering') c.set({ step: 'wearing' }, 'he puts his mitts on')
    },
    serving: () => {
      if (step() === 'wearing') c.set({ step: 'serving' }, 'he takes the tray out, mitts on')
    },
    served: () => {
      if (step() === 'serving' || step() === 'wearing') c.rearm('he hung his mitts back')
    },
    burnt: () => {
      if (step() === 'answering') c.set({ step: 'burnt' }, 'he grabbed the tray bare-handed')
    },
    choreWanted: () => (step() === 'idle' && hidden(v())) || step() === 'returning',
    picked: () => {
      if (step() === 'idle' && hidden(v())) c.set({ step: 'returning' }, 'he fished his mitts out of the sink')
    },
    dropped: () => {
      if (step() === 'returning') c.rearm('he put his mitts back')
    }
  }
}
export type OvenHooks = ReturnType<typeof ovenHooks>
