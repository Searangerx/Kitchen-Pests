// Walk-in Lock-in. There's no room behind the walk-in door, so it's staged: at rest the door stands open
// (swung 85 degrees into the room), held by the Door Wedge; when he goes "in" he steps into the doorway and is hidden.
//  1. kick the Door Wedge out (it slides away; the door stays open by itself)                       -> 'kicked'
//  2. only the soup's milk run sends him in (Hot Burner, ../chef/errands.ts milkRun): with this chain on he fetches
//     the milk from inside the walk-in. Wedge gone: the door swings shut behind him (slam)          -> 'shut'
//  3. turn the Thermostat Dial to cold while he's shut in (a ~6 s window while he bangs on the door) -> 'cold'
//  4. he bursts out frozen (the hit): drops the milk, so the soup goes back to 'salted' (that milk run pays once)
//                                                                                                   -> 'burst'
// Not cold in time: he shoulders the door open ('open'), puts the wedge back (the chain re-arms) and carries on with
// the milk as normal (the Hot Burner can still pay on that run, unless he's wise to it).
// Burner first: once he's wise to the Hot Burner its salt still sends him for milk while this chain is on and not
// wise (burner.ts servesWhenWise); the tracker says "Salt the soup to send him for milk".
// After the freeze (WISE_UP): he sets the thermostat back and re-wedges the door (ChainDef.tidy); rests at 'wedged'.
// Wrong order: the thermostat turned cold while the door is open = mess 'frost' (mist at the doorway). Seen from his
// walk-in stop he turns it back; if he arrives on the milk run first he turns it back before going in.
import { stationStop } from '../chef/loop'
import { yawDegrees } from '../chef/nav'
import type { ChainDef, ChainView } from './types'

export const WALKIN = {
  grabSeconds: 1.6, // inside, grabbing the milk (hidden)
  bangSeconds: 8, // shut in, banging on the door: the window for the thermostat (6 -> 8, 2026-11-24 playtest: stuck longer)
  shiverSeconds: 4.5, // the hit
  shoulderSeconds: 1.6, // shouldering the door open
  wedgeSeconds: 1.4, // putting the wedge back
  defrostSeconds: 1.4, // turning the thermostat back
  resetSeconds: 12, // after the hit, until the wedge is back
  stuckSeconds: 30, // shut / cold with nobody inside (a reset mid-trip): the door opens again
  openSeconds: 45 // shouldered open but the wedge never went back (shouldn't happen): re-arm anyway
}
// The walk-in doorway is on the left wall, z 7..21 (hinge at z 21); his 'walk-in' stop (14, 14) faces it.
export const DOORWAY_AT = { x: 3, z: 14 }
export const DOOR_STOP = { x: 8, z: 15, yaw: -90 } // in the doorway: where he "goes in"
export const WEDGE_AT = { x: 12, z: 19.8 } // the Door Wedge under the open door
export const WEDGE_STOP = { x: 14, z: 17, yaw: yawDegrees({ x: 14, z: 17 }, WEDGE_AT) }
const THERMO_AT = { x: 2.9, z: 24 } // on the wall beside the doorway (behind the open door, from the room)
export const THERMO_STOP = { x: 17, z: 25, yaw: yawDegrees({ x: 17, z: 25 }, THERMO_AT) } // round the free end of the open door
export const WALKIN_STOP = stationStop('walk-in')
export const WEDGE = 'Door Wedge'
export const DIAL = 'Thermostat Dial'
// Press reach for the dial (../traps.ts): it is at (3.2, 18.5, 24). From the floor just in front of the shut door
// (x 3-6, z 18-21) it is 18.8-19.7 m, from the milk crate tops ~15.5 m, from the left counter top ~4 m.
export const DIAL_REACH = 20

const DOOR_OPEN = ['wedged', 'kicked', 'open']
const WEDGE_OUT = ['kicked', 'shut', 'cold', 'burst', 'open']
export const walkinLook = {
  doorShut: (s: ChainView) => s.step === 'shut' || s.step === 'cold',
  wedgeOut: (s: ChainView) => WEDGE_OUT.includes(s.step),
  cold: (s: ChainView) => s.step === 'cold' || s.step === 'burst' || s.mess === 'frost',
  mist: (s: ChainView) => s.mess === 'frost'
}

export const walkin: ChainDef = {
  id: 'walkin',
  title: 'Walk-in Lock-in',
  goal: 'Lock him in the walk-in', // the tracker's goal line (2026-11-25: goals, not steps)
  colour: [0.35, 0.9, 1], // ice blue: its glows and its tracker swatch
  syncId: 14,
  needs: ['burner'], // only the soup's milk run sends him in
  steps: ['wedged', 'kicked', 'shut', 'cold', 'burst', 'open'],
  props: [WEDGE, DIAL],
  presses: [
    {
      prop: WEDGE,
      when: (s) => s.step === 'wedged',
      to: 'kicked',
      mess: (s) => s.mess, // kicking the wedge doesn't excuse a thermostat turned too soon
      hover: 'Kick the wedge out from under the door',
      did: 'kicked the door wedge out'
    },
    { prop: DIAL, when: (s) => s.step === 'shut', to: 'cold', hover: 'Turn the walk-in to FREEZING!', did: 'turned the walk-in to freezing with him inside' }
  ],
  wrong: [{ prop: DIAL, when: (s) => DOOR_OPEN.includes(s.step), mess: 'frost', did: 'turned the walk-in to freezing with the door wide open' }],
  messes: [
    {
      id: 'frost',
      at: DOORWAY_AT,
      seenFrom: WALKIN_STOP,
      radius: 20,
      fix: {
        stand: THERMO_STOP,
        anim: 'TurnKnob',
        seconds: WALKIN.defrostSeconds,
        walkSays: 'Brrr! Why is it so COLD by my walk-in?!',
        says: 'Who turned my thermostat to ICE?! Back to normal...',
        explains: 'Oh, who turned the thermostat down. That would have been dangerous if I got stuck in there!',
        again: 'Now... that THERMOSTAT!',
        after: 'walk-in'
      },
      reset: () => ({}) // the dial goes back; the wedge stays wherever it is
    }
  ],
  timers: [
    { step: 'burst', seconds: WALKIN.resetSeconds },
    { step: 'shut', seconds: WALKIN.stuckSeconds, to: 'open' },
    { step: 'cold', seconds: WALKIN.stuckSeconds, to: 'open' },
    { step: 'open', seconds: WALKIN.openSeconds }
  ],
  // after the freeze (WISE_UP): thermostat back to normal, then the wedge back under the door ('walkin-tidy'); the
  // chain rests at 'wedged' (door open on its wedge, dial normal), wise. ('kicked' while wise = half done.)
  tidy: { when: (s) => s.step === 'burst' || s.step === 'kicked', errand: 'walkin-tidy' },
  wise: { says: 'Ha! Nobody locks ME in twice!' },
  // the dial sits 18.5 m up the wall beside the doorway: pressable from the floor in front of the (shut) door and from
  // the milk crates, not only from the left counter top (DIAL_REACH)
  reach: { [DIAL]: DIAL_REACH },
  hints: (s, other) => {
    // wise to the burner: the soup still sends him for milk (burner.ts servesWhenWise), so say so
    const salt = other?.('burner')?.wise ? 'Salt the soup to send him for milk' : ''
    if (s.mess === 'frost')
      return [
        { text: 'Too cold too soon! He will turn it back', now: true },
        { text: "Wedge first; turn it cold once he's shut in" }
      ]
    switch (s.step) {
      case 'wedged':
        return [
          { text: 'Kick the wedge under the walk-in door', now: true },
          { text: salt || 'Salt his soup: he fetches milk in there' },
          { text: 'Thermostat to cold once he is shut in' }
        ]
      case 'kicked':
        return [
          { text: 'Wedge kicked out: the door will swing shut', done: true },
          { text: salt || 'Wait for his milk run (salt the soup!)', now: true },
          { text: 'Then thermostat to cold (beside the door)' }
        ]
      case 'shut':
        return [{ text: 'SLAM! He is locked in the walk-in', done: true }, { text: 'QUICK! Thermostat to cold (beside the door)', now: true }]
      case 'cold':
        return [{ text: 'Freezing in there!', done: true }, { text: 'Wait for him to burst out...', now: true }]
      case 'open':
        return [{ text: 'Too slow! He shouldered the door open', done: true }, { text: salt ? 'Kick the wedge again, then salt the soup' : 'He puts the wedge back: kick it again after' }]
      default:
        return [{ text: 'BRRR! Resetting{left}', done: true }]
    }
  },
  status: (prop, s) => {
    if (prop === WEDGE) {
      if (s.step === 'open') return 'He is putting it back'
      if (s.step === 'burst') return 'Kicked away (resetting{left})'
      return walkinLook.wedgeOut(s) ? 'Kicked away' : undefined
    }
    if (s.mess === 'frost') return 'Freezing (he will turn it back)'
    if (s.step === 'cold') return 'FREEZING!'
    if (s.step === 'burst') return 'Freezing (resetting{left})'
    return 'Turn it to freezing (too soon! wait till he is shut in)'
  },
  reaction: 'He froze stiff in the walk-in!'
}

/** What the milk run asks about the Walk-in Lock-in (../chef/errands.ts WalkInHooks). */
export function walkinHooks(c: {
  get(): ChainView
  set(p: Partial<ChainView>, why: string): void
  rearm(why: string): void
  fixed(mess: string, holdSeconds: number): void
}) {
  const v = () => c.get()
  const step = () => v().step
  return {
    /** This chain is part of the fight: the milk is fetched from inside the walk-in. */
    on: () => !v().off,
    frosty: () => v().mess === 'frost',
    defrost: () => c.fixed('frost', WALKIN.defrostSeconds),
    /** He's inside: does the door swing shut behind him (the wedge is gone)? */
    shutsBehind: () => step() === 'kicked' && !v().wise, // (wise and 'kicked': he's halfway through tidying it)
    slam: () => {
      if (step() === 'kicked') c.set({ step: 'shut' }, 'the door swung shut behind him')
    },
    isCold: () => step() === 'cold',
    frozen: () => {
      if (step() === 'cold') c.set({ step: 'burst' }, 'he burst out frozen')
    },
    shoulder: () => {
      if (step() === 'shut' || step() === 'cold') c.set({ step: 'open' }, 'he shouldered the door open')
    },
    rewedge: () => {
      if (step() === 'open') c.rearm('he put the wedge back')
    }
  }
}
export type WalkinHooks = ReturnType<typeof walkinHooks>
