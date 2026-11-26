// Pepper Sneeze, over his prep table:
//  1. unhook the Hook Pan (the Pan Hook swings open; the pan hangs loose and sways)      flag PAN_LOOSE
//  2. loosen the Pepper Mill Lid (it sits askew)                                          flag LID_LOOSE
//  3. at his prep-table stop he seasons ('Grind'), a pepper cloud bursts, he sneezes ('Sneeze'), and the jolt drops the
//     pan on his head: the hit ('fallen', the bonked reaction)
// Lid loose but the pan still hooked: he sneezes, no hit, but he's blinded (ignores sight reports) ~5 s, then he
// tightens the lid (re-armed). Pan unhooked but the lid tight: at his prep stop he sees it swinging and hooks it back.
// After the clang (WISE_UP): he rehangs the pan and tightens the lid (ChainDef.tidy); rests at 'ready', nothing loose.
// The Pantry Avalanche also starts at the prep-table stop (the flour tin): pepper goes first (it's earlier in CHAINS),
// and when the pepper trip ends he goes straight on to the flour tin if that's armed (pepperRun's then), so one
// visit can serve both.
import { stationStop } from '../chef/loop'
import { yawDegrees } from '../chef/nav'
import type { ChainDef, ChainView, Line } from './types'

export const PEPPER = {
  grindSeconds: 1.5,
  sneezeSeconds: 2.6, // three inhales, then the blast
  blindSeconds: 5, // rubbing his eyes: sees nothing
  tightenSeconds: 1.2,
  hookSeconds: 1.8, // HookBack is 1.79 s
  bonkedSeconds: 4,
  resetSeconds: 12, // after the hit, until the pan is back on its hook
  safetySeconds: 30 // seasoning / sneezing with nobody finishing it (shouldn't happen): re-arm
}
export const HOOK_PAN = 'Hook Pan'
export const PEPPER_MILL = 'Pepper Mill'
export const PAN_LOOSE = 1
export const LID_LOOSE = 2
export const PREP_STOP = stationStop('prep table')
const MILL_AT = { x: 68, z: 33 }
const PAN_AT = { x: 60, z: 32 }
export const MILL_FACE = yawDegrees(PREP_STOP, MILL_AT)
export const PAN_FACE = yawDegrees(PREP_STOP, PAN_AT)

const has = (s: ChainView, bit: number) => (s.flags & bit) !== 0
export const pepperLook = { panLoose: (s: ChainView) => has(s, PAN_LOOSE), lidLoose: (s: ChainView) => has(s, LID_LOOSE) }

function setLines(s: ChainView): Line[] {
  const pan = has(s, PAN_LOOSE)
  const lid = has(s, LID_LOOSE)
  const lines: Line[] = [
    { text: 'Unhook the pan over the front prep table', done: pan, now: !pan },
    { text: 'Loosen the pepper mill (front table, towel)', done: lid, now: pan && !lid }
  ]
  if (pan && lid) lines.push({ text: 'Trap set: wait for him to season...', now: true })
  else if (lid) lines.push({ text: 'Pan still hooked: he will only sneeze' })
  else if (pan) lines.push({ text: 'He hooks it back if he sees it swinging' })
  else lines.push({ text: 'He seasons at his prep-table stop' })
  return lines
}

export const pepper: ChainDef = {
  id: 'pepper',
  title: 'Pepper Sneeze',
  goal: 'Bring his pan down on his head', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [0.35, 1, 0.25], // green: its glows and its tracker swatch
  syncId: 15,
  steps: ['ready', 'seasoning', 'sneezing', 'fallen'],
  props: [HOOK_PAN, PEPPER_MILL],
  // the pan hangs with its bottom at 24.8 m over the 14.4 m prep table top: the usual 8 m reach can't touch it
  reach: { [HOOK_PAN]: 12 },
  presses: [
    {
      prop: HOOK_PAN,
      when: (s) => (s.step === 'ready' || s.step === 'seasoning') && !has(s, PAN_LOOSE),
      to: (s) => s.step,
      flag: PAN_LOOSE,
      hover: 'Unhook the pan over his prep table',
      did: 'unhooked the pan over the prep table'
    },
    {
      prop: PEPPER_MILL,
      when: (s) => s.step === 'ready' && !has(s, LID_LOOSE),
      to: 'ready',
      flag: LID_LOOSE,
      hover: 'Loosen the pepper mill lid',
      did: 'loosened the pepper mill lid'
    }
  ],
  wrong: [],
  messes: [],
  timers: [
    { step: 'fallen', seconds: PEPPER.resetSeconds },
    { step: 'seasoning', seconds: PEPPER.safetySeconds },
    { step: 'sneezing', seconds: PEPPER.safetySeconds }
  ],
  stops: [{ station: 'prep table', when: (s) => s.step === 'ready' && (s.flags & (PAN_LOOSE | LID_LOOSE)) !== 0, errand: 'pepper-run' }],
  // after the clang (WISE_UP): the pan back on its hook, the lid screwed tight ('pepper-tidy'); rests at 'ready' with
  // nothing loose, wise. ('ready' with a bit still set while wise = half done.)
  tidy: { when: (s) => s.step === 'fallen' || (s.step === 'ready' && (s.flags & (PAN_LOOSE | LID_LOOSE)) !== 0), errand: 'pepper-tidy' },
  wise: { says: 'A loose pan? I SEE it this time!' },
  hints: (s) => {
    switch (s.step) {
      case 'ready':
        return setLines(s)
      case 'seasoning':
      case 'sneezing':
        return [{ text: 'He is seasoning...', done: true }, { text: 'Ah... AH... CHOO!', now: true }]
      default:
        return [{ text: 'CLANG! Resetting{left}', done: true }]
    }
  },
  status: (prop, s) => {
    if (s.step === 'fallen') return prop === HOOK_PAN ? 'On the floor (resetting{left})' : 'Lid loose'
    if (prop === HOOK_PAN) return has(s, PAN_LOOSE) ? 'Swinging loose' : undefined
    return has(s, LID_LOOSE) ? 'Lid loose' : undefined
  },
  reaction: 'He sneezed the pan down onto his head!'
}

/** What the pepper run asks about Pepper Sneeze. */
export function pepperHooks(c: { get(): ChainView; set(p: Partial<ChainView>, why: string): void; rearm(why: string): void }) {
  const v = () => c.get()
  const step = () => v().step
  return {
    wanted: () => (step() === 'ready' && (v().flags & (PAN_LOOSE | LID_LOOSE)) !== 0) || step() === 'seasoning' || step() === 'sneezing',
    lidLoose: () => has(v(), LID_LOOSE),
    panLoose: () => has(v(), PAN_LOOSE),
    seasoning: () => {
      if (step() === 'ready') c.set({ step: 'seasoning' }, 'he grinds some pepper')
    },
    sneezing: () => {
      if (step() === 'seasoning') c.set({ step: 'sneezing' }, 'pepper cloud: he sneezes')
    },
    dropped: () => {
      if (step() === 'sneezing') c.set({ step: 'fallen' }, 'the pan came down on his head')
    },
    lidBack: () => {
      if (step() === 'sneezing') c.set({ step: 'ready', flags: v().flags & ~LID_LOOSE }, 'he tightened the lid')
    },
    rehook: () => {
      if (step() === 'ready') c.set({ flags: v().flags & ~PAN_LOOSE }, 'he hooked the pan back')
    }
  }
}
export type PepperHooks = ReturnType<typeof pepperHooks>
