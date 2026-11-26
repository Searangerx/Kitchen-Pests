// Lures: things players switch on to pull the chef where they want him. They score no hit. One lap of
// his station loop takes ~83 s, so chains that wait for his next visit feel slow, and a trap is easier to set while
// he's looking the other way. Rules run on the server (./lure-rules.ts, wrapped by ../traps-server.ts); the brain
// (../chef/server.ts) answers them with lureErrand (../chef/errands.ts); clients draw them (./lures.draw.ts, glue in
// ../traps.ts) and list them under DISTRACTIONS (../ui.tsx). Plain code, no engine imports, so it can be simulated.
//
// Each lure has one synced ChainState (../chef/shared.ts) on its syncId, with step one of LURE_STEPS:
//   idle      -> waiting for a player (its glow is on)
//   ringing   -> switched on; he answers as soon as he's free enough, or it stops by itself after LURE.ringSeconds
//   answering -> he's on his way to it (a chase or a newer lure sends it back to ringing)
//   cooldown  -> he dealt with it; can't be used again for LURE.cooldownSeconds (glow off, hover counts down)
//   ignored   -> he's had ENOUGH (LURE.patience*): after answering patienceAnswers lures within patienceWindow s he
//                ignores every lure for ignoreSeconds (glow off, presses refused, hover and tracker say so)
//   off       -> its pieces aren't in the scene: disabled, never drawn or listed
// flags: the Order Tickets keep which ticket (1-3) was pinned; the Kitchen Radio keeps which station it's on (1-4,
// RADIO_STATIONS, kept through every step: ./lure-rules.ts). mess and wise are unused.
//
// The Kitchen Radio chooses the music: it's on a random station for each fight (and for the
// waiting room before it). Turning the dial puts it on STATIC while the lure is going (ringing / answering): the music
// ducks out and the radio hisses. When he retunes it (he deals with it), or nobody comes and it stops by itself, or he
// has had ENOUGH while it's going, it lands on a DIFFERENT station. ../sfx.ts plays the station; ../ui.tsx says it.
import type { LureTrip, Spot } from '../chef/errands'
import type { ChainView, Line } from './types'

export const LURE_STEPS = ['idle', 'ringing', 'answering', 'cooldown', 'ignored', 'off']

/** The radio's stations, one per music direction in assets/Audio/music (music_<key>_intro / _sneak / _chase.ogg). */
export const RADIO_STATIONS = [
  { dir: 'A_pizzicato_bassoon', key: 'a', name: 'Pizzicato FM' },
  { dir: 'B_kitchen_swing', key: 'b', name: 'Swing Kitchen 101' },
  { dir: 'C_bistro_waltz', key: 'c', name: 'Bistro Waltz AM' },
  { dir: 'D_ticktock_stealth', key: 'd', name: 'Tick-Tock Radio' }
]
/** Before the radio's state has arrived (or with flags 0): Bistro Waltz, the old default direction. */
export const DEFAULT_STATION = 2
/** The station (0-based index into RADIO_STATIONS) from the radio's ChainState flags (1-based). */
export const stationOf = (flags: number) => (flags >= 1 && flags <= RADIO_STATIONS.length ? flags - 1 : DEFAULT_STATION)
/** The radio is between stations (static, no music) while its lure is going. */
export const onStatic = (step: string) => step === 'ringing' || step === 'answering'

export const LURE = {
  ringSeconds: 15, // switched on while he's busy: he answers once he's free, else it stops by itself after this long
  cooldownSeconds: 20, // after he deals with it
  offSeconds: 1.2, // switching off the blender / retuning the radio ('TurnKnob')
  bellSeconds: 4, // "Order up?!... no one."
  readSeconds: 1.6, // reading an order ticket
  look: 2, // after answering any lure he looks round for whoever did it (LookAround)
  lookSweep: 70, // degrees either side
  ticketWalkRadius: 30, // a ticket pinned while he's this close to the pass counter: he walks over to read it; further, he reads it from afar
  ticketReach: 10, // metres: the tickets hang from 19.5 m (lowered from 28.8, 2026-11-24 playtest: too high, easy to miss), at eye level on the pass counter top (14.4 m)
  speed: 1.25, // x his walk speed: he hurries over
  // His patience (three lures spammed in rotation kept him answering ~12 times in 3 minutes)
  patienceAnswers: 2, // dealing with this many lures...
  patienceWindow: 40, // ...within this many seconds...
  ignoreSeconds: 25, // ...and he ignores every lure for this long
  enoughSeconds: 2.2, // his tell: he fumes ('Fume') instead of looking round
  enoughSays: 'ENOUGH! I have a kitchen to RUN!'
}

// Where he stands to deal with each lure (on the walkable floor, facing it). His pass stop is CHEF_LOOP's 'pass'.
// The owner moved the blender along Prep Table 1 to (42.43, 61.5): same aisle line, in front of it.
export const BLENDER_STOP = { x: 42.4, z: 72, yaw: 180 } // range aisle, facing the Countertop Blender on Prep Table 1
export const RADIO_STOP = { x: 109, z: 26, yaw: 90 } // dish-pit aisle, facing the Kitchen Radio on the counter over the dishwasher (122, 26)
// Front aisle at the pass counter, facing the Service Bell (52, 14.4, 9.5) and the ticket rail in the window
// (46-58, 19.5, 2.9). His CHEF_LOOP 'pass' stop (70, 18) is 18 m along from the bell, so the bell and tickets get this.
export const PASS_COUNTER_STOP = { x: 52, z: 18, yaw: 180 }
// Which station each Order Ticket sends him to (CHEF_LOOP labels).
// Ticket 2 sends him to the prep table, where he checks his flour tin (the Pantry Avalanche starts there).
export const TICKET_STATIONS = ['range', 'prep table', 'dish pit']
export const ORDER_TICKETS = ['Order Ticket 1', 'Order Ticket 2', 'Order Ticket 3']

/** Where he is, for working out a trip. */
export type TripContext = { chef: Spot }
/** A lure's trip, and where he carries on afterwards: at a CHEF_LOOP station (skip: the one after it). at: he ends up
 *  at that station, so whatever a chain wants doing there (ChainDef.stops) starts straight away. */
export type LurePlan = { trip: LureTrip; then: { label: string; skip?: boolean }; at?: string }

export type LureDef = {
  id: string
  title: string
  syncId: number
  props: string[] // pieces players press
  pieces: string[] // every piece it needs (props included); any missing and the lure is off
  reach?: number // press distance (the usual prop reach if left out)
  stations?: number // its flags hold a station (1..stations), kept through every step change (./lure-rules.ts)
  hover(prop: string): string // idle hover: what pressing it does
  hint: string // tracker line while idle
  ringing(v: ChainView): string // tracker / hover while it's going
  plan(v: ChainView, k: TripContext): LurePlan
}

const look = (says: string) => ({ seconds: LURE.look, sweep: LURE.lookSweep, says })
const yawTo = (from: Spot, to: Spot) => (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI
const ticketOf = (v: ChainView) => Math.min(TICKET_STATIONS.length, Math.max(1, v.flags)) // 1-based
const shout = (label: string) => label.toUpperCase()

export const blender: LureDef = {
  id: 'blender',
  title: 'Countertop Blender',
  syncId: 20,
  props: ['Countertop Blender'],
  pieces: ['Countertop Blender', 'Countertop Blender Glow', 'Blender Jug Lid'],
  hover: () => 'Switch the blender on',
  hint: 'Switch on the blender (back table, crates)',
  ringing: () => 'The blender is rattling away!',
  plan: () => ({
    trip: {
      stand: BLENDER_STOP,
      face: BLENDER_STOP.yaw,
      anim: 'TurnKnob',
      seconds: LURE.offSeconds,
      walkSays: 'WHO turned that ON?!',
      says: 'OFF! You noisy thing!',
      again: 'That BLENDER is still going!',
      look: look('Now... WHO did that?')
    },
    then: { label: 'range' }
  })
}

export const radio: LureDef = {
  id: 'radio',
  title: 'Kitchen Radio',
  syncId: 21,
  props: ['Radio Dial'],
  pieces: ['Kitchen Radio', 'Radio Dial', 'Radio Dial Glow'],
  stations: RADIO_STATIONS.length,
  hover: () => 'Turn the dial: static! (he hates it)',
  hint: 'Turn the radio dial (dish pit, steam up)',
  ringing: () => 'The radio is hissing static!',
  plan: () => ({
    trip: {
      stand: RADIO_STOP,
      face: RADIO_STOP.yaw,
      anim: 'TurnKnob',
      seconds: LURE.offSeconds,
      walkSays: 'Who touched my RADIO?!',
      says: 'There. MY station.',
      again: 'That RACKET! My radio!',
      look: look('Someone is in here...')
    },
    then: { label: 'dish pit' }
  })
}

export const bell: LureDef = {
  id: 'bell',
  title: 'Service Bell',
  syncId: 22,
  props: ['Service Bell'],
  pieces: ['Service Bell', 'Service Bell Glow'],
  hover: () => 'Ring the service bell',
  hint: 'Ring the service bell (pass counter)',
  ringing: () => 'Ding! He thinks an order is up',
  plan: () => ({
    trip: {
      stand: PASS_COUNTER_STOP,
      face: PASS_COUNTER_STOP.yaw,
      anim: 'ReadEmpty',
      seconds: LURE.bellSeconds,
      walkSays: 'Order up? Coming!',
      says: 'Order up?!... no one.',
      again: 'The BELL! Someone rang!',
      look: look('Is this some kind of JOKE?')
    },
    then: { label: 'pass', skip: true },
    at: 'pass' // dirty dishes rung up on the pass: he takes them now
  })
}

export const tickets: LureDef = {
  id: 'tickets',
  title: 'Order Tickets',
  syncId: 23,
  props: ORDER_TICKETS,
  pieces: ORDER_TICKETS, // no glow children: they sway gently while ready instead (lures.draw.ts)
  reach: LURE.ticketReach,
  hover: (prop) => {
    const i = ORDER_TICKETS.indexOf(prop)
    return `Pin an order for the ${shout(TICKET_STATIONS[Math.max(0, i)])}`
  },
  hint: 'Pin an order ticket (pass window, from the counter)',
  ringing: (v) => `Order: ${shout(TICKET_STATIONS[ticketOf(v) - 1])} (another ticket swaps it)`,
  plan: (v, k) => {
    const station = TICKET_STATIONS[ticketOf(v) - 1]
    const pass = PASS_COUNTER_STOP
    const near = Math.hypot(k.chef.x - pass.x, k.chef.z - pass.z) <= LURE.ticketWalkRadius
    const face = near ? pass.yaw : yawTo(k.chef, pass)
    return {
      trip: {
        stand: near ? pass : undefined, // close by he walks over; otherwise he squints at it from where he is
        face,
        anim: 'ReadTicket',
        seconds: LURE.readSeconds,
        walkSays: near ? 'A new order? Let me see...' : `Hm? An order for the ${shout(station)}?`,
        says: `The ${shout(station)}? Coming up!`,
        again: 'That ORDER ticket...',
        look: look('...who pinned that?')
      },
      then: { label: station }
    }
  }
}

/** Swapping the order (2026-11-24 playtest: "make the tickets easier to swap so players can send him where they want"):
 *  while an order is pinned and he hasn't read it yet (ringing, or on his way), pressing ANOTHER ticket re-pins that one
 *  instead. He re-plans for the newer order (the brain's "the newer call wins"). */
export function canSwapTicket(def: LureDef, prop: string, v: ChainView) {
  if (def.id !== tickets.id || (v.step !== 'ringing' && v.step !== 'answering')) return false
  const i = ORDER_TICKETS.indexOf(prop)
  return i >= 0 && ticketOf(v) !== i + 1
}

/** Every lure, in tracker order. */
export const LURES: LureDef[] = [blender, radio, bell, tickets]
export const lureFor = (id: string) => LURES.find((l) => l.id === id)
export const lureOfProp = (prop: string) => LURES.find((l) => l.props.includes(prop))
export const freshLure = (): ChainView => ({ step: 'idle', flags: 0, mess: '', wise: false, off: false })

/** Hover text for a lure prop. coolLeft: seconds of cooldown (or of being ignored) left, if this client knows. */
export function lureHover(def: LureDef, prop: string, v: ChainView, coolLeft?: number) {
  if (canSwapTicket(def, prop, v)) return `Swap the order: send him to the ${shout(TICKET_STATIONS[ORDER_TICKETS.indexOf(prop)])}`
  switch (v.step) {
    case 'idle':
      return def.hover(prop)
    case 'ringing':
      return `${def.ringing(v)} (he'll come when he's free)`
    case 'answering':
      return "He's coming! HIDE!"
    case 'cooldown':
      return coolLeft !== undefined ? `He's watching it (ready in ${Math.ceil(coolLeft)}s)` : "He's watching it (cooling down)"
    case 'ignored':
      return coolLeft !== undefined ? `He's had ENOUGH of distractions (back in ${Math.ceil(coolLeft)}s)` : "He's had ENOUGH of distractions: he's ignoring it for now"
    default:
      return ''
  }
}

/** The tracker line for a lure ('off' lures aren't listed). */
export function lureLine(def: LureDef, v: ChainView, coolLeft?: number): Line {
  switch (v.step) {
    case 'ringing':
      return { text: def.ringing(v), now: true }
    case 'answering':
      return { text: `${def.title}: he's on his way. HIDE!`, now: true }
    case 'cooldown':
      return { text: `${def.title}: he's wary (ready in ${coolLeft !== undefined ? `${Math.ceil(coolLeft)}s` : 'a bit'})` }
    case 'ignored':
      return { text: `${def.title}: ignored (${coolLeft !== undefined ? `back in ${Math.ceil(coolLeft)}s` : 'for now'})` }
    default:
      return { text: def.hint }
  }
}
