// Chef brain and trap-chain state, shared between the Multiplayer Server and every client.
// The server decides what the chef does; clients report what he can see and animate him.
// Must be imported statically (index.ts) so these are defined before the engine seals.
import { engine, Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'

export const CHEF_SYNC_ID = 2 // explicit network id for the one chef entity

/** Where he stands and faces. Written by the server ~10x a second; clients smooth it. */
export const ChefPose = engine.defineComponent('chef::Pose', {
  x: Schemas.Number,
  z: Schemas.Number,
  yaw: Schemas.Number // degrees, 0 = facing +z
})

/** What he's doing. Changes rarely, so it's kept apart from the pose. */
export const ChefState = engine.defineComponent('chef::State', {
  mode: Schemas.String, // away (between fights: hidden, parked in the walk-in) | routine | notice | chase | grab | carry | toss | search | slip |
  //   glance (looking over his shoulder at a station) | heard (turning to a noise) | reachin (paw into a mouse hole) | yank (dragging someone
  //   out of one) | stakeout (waiting by a hole) | taste | check | fetch | return | burn | reachup | bonked | fix | mop | carrystack | lure | inside (hidden in the walk-in) | frozen | scald | season | sneeze | blinded | surrender | kneel | gloat
  target: Schemas.String, // wallet (lower case) of the player he's after, or ''
  hits: Schemas.Int,
  grabId: Schemas.Int, // bumps on every grab, so the caught client runs its throw once
  says: Schemas.String, // the line over his head
  phase: Schemas.String, // lobby (between fights: freeplay, he's away, players vote to start; brain.ts LOBBY) | fight | won | lost (the clock ran out)
  needed: Schemas.Int, // hits to win this fight (set from the player count when the fight starts)
  timeLeft: Schemas.Int, // whole seconds left on the fight clock (FIGHT.timeLimit while waiting)
  startsIn: Schemas.Int, // lobby: whole seconds until the fight starts (0: no countdown, or holding for someone's intro)
  waitingOn: Schemas.Int, // lobby: players here still in their intro
  present: Schemas.Int, // lobby: players here
  ready: Schemas.String, // comma-separated wallets (lower case) here and out of their intro
  voted: Schemas.String, // lobby: comma-separated wallets (lower case) that voted to start
  anim: Schemas.String, // clip override for the current step ('' = clients pick from mode); see CLIP_FALLBACK in client.ts
  carrying: Schemas.String, // what he's holding ('' = nothing); ./carry.ts says which piece and which hand
  hitBy: Schemas.String, // chain id of the last hit (for the toast)
  snubbed: Schemas.String, // comma-separated wallets (lower case) he gave up on and is ignoring for now (no hunted alert)
  alert: Schemas.Int, // 0-100: how sure he is about the player he's peering at (notice); 100 in a chase (brain.ts SUSPICION)
  grabSpot: Schemas.String // "x,y,z": where the bucket comes down when it isn't on the player (dragged out of a hole), else ''
})

/** One trap chain's progress (../chains/), one entity per chain on its ChainDef.syncId. Written by the server only.
 *  Lures (../chains/lures.ts) use the same component on their LureDef.syncId (20+): step idle | ringing |
 *  answering | cooldown | ignored | off, flags = which order ticket, or the radio's station (1-4, RADIO_STATIONS).
 *  Clients draw from (step, flags, mess, wise) alone, so someone arriving late sees the same picture. */
export const ChainState = engine.defineComponent('chain::State', {
  id: Schemas.String, // ChainDef.id
  step: Schemas.String, // one of ChainDef.steps
  flags: Schemas.Int, // the chain's own bits (pantry: cans and flour; burner: knob turned early)
  mess: Schemas.String, // an out-of-order press left this mess ('' none); he fixes it when he sees it
  wise: Schemas.Boolean, // he's wise to it: no re-arm for the rest of the fight (WISE_UP)
  off: Schemas.Boolean, // not part of this fight's trap set (../chains/trap-set.ts): no glow, presses ignored, not listed
  holder: Schemas.String, // wallet (lower case) of the player carrying the chain's hand-carried prop ('' no one); ../carried.ts draws it on them
  seq: Schemas.Int, // bumps on every change, so clients can tell a live change from what they saw on arrival
  // whole seconds left on the current step's timer, or a lure's cooldown / ignored spell (0: none, or it's run out). The server keeps it
  // current WITHOUT bumping seq: it's only for a player arriving mid-step, whose countdown starts from it (../traps.ts)
  left: Schemas.Int
})

/** M2 "he wises up": a chain that lands a hit stays spent for the rest of the fight. There are six chains,
 *  and the trap set always leaves one spare (design/decisions.md: 4/5/6 traps on for 3/4/5 hits). */
export const WISE_UP = true

/** Dev tools (the 'dev' message, F9-style key in ../ending.ts): MUST be false before a deploy. */
export const DEV_TOOLS = false

export const room = registerMessages({
  // Client -> server, ~4x a second while the chef can see you or is chasing you.
  // air: flying (gliding, an updraft, a launch: more than 3 m over whatever is under them), so he can swat them.
  // crouch: crouching (slower to spot). hole / deep: the mouse-hole nook they're in ('' none) and how far past its mouth
  // (metres), so he can reach in after them (brain.ts REACH_IN).
  report: Schemas.Map({
    x: Schemas.Number, y: Schemas.Number, z: Schemas.Number, visible: Schemas.Boolean, air: Schemas.Boolean,
    crouch: Schemas.Boolean, hole: Schemas.String, deep: Schemas.Number
  }),
  // Client -> server: you landed after being thrown (or the throw gave up).
  thrown: Schemas.Map({ ok: Schemas.Boolean }),
  // Client -> server: I pressed a trap prop ("Sink Plug", "Dish Tap", ...). Sent for every press; the server decides.
  press: Schemas.Map({ prop: Schemas.String }),
  // Client -> server: I put down what I was carrying by hand (prop: its name, for the log); it goes back where it lives.
  putdown: Schemas.Map({ prop: Schemas.String }),
  // Client -> server: my intro is over (watched or skipped). Re-sent until ChefState.ready lists me.
  ready: Schemas.Map({ skipped: Schemas.Boolean }),
  // Client -> server: lobby vote to start the fight (on), or taking it back (brain.ts LOBBY).
  vote: Schemas.Map({ on: Schemas.Boolean }),
  // Client -> server, dev only (DEV_TOOLS): 'win' skips to the win.
  dev: Schemas.Map({ what: Schemas.String }),
  // Client -> server: I touched the flag on the roof (../roof.ts): add me to RoofRats.
  roofrat: Schemas.Map({ ok: Schemas.Boolean })
})

/** Roof easter egg: who has touched the flag on the roof this session. Server-written (../roof-server.ts);
 *  every client puts a ROOF RAT plate over those players' nametags (../roof.ts). */
export const ROOF_SYNC_ID = 40
export const RoofRats = engine.defineComponent('roof::Rats', {
  wallets: Schemas.String // comma-separated wallets, lower case
})

// Tunables shared by both sides, his grab clips and the fight's timings live in ./brain.ts (plain code, so the
// simulations run the same brain).
export { CHEF, GRABS, grabFor, GRAB, GRAB_STRETCH, FIGHT, LOBBY, STORM, TOSS_SPOT, hitsToWin, furyOf, sightHalfAngleAt } from './brain'
// The feast is laid out in the front aisle (the ending, ./ending.ts).
export const FEAST_CENTRE = { x: 102, z: 26 } // in front of the dining doors he storms out of (brain.ts STORM)

// His station loop lives in ./loop.ts (plain code, so the chain rules and simulations read the same stops).
// Other spots he walks to: RANGE_STOP / MILK_STOP / BURN_SPOT (../chains/burner.ts), BLENDER_STOP / RADIO_STOP
// (../chains/lures.ts), TOSS_SPOT and STORM (./brain.ts).
export { CHEF_LOOP, stationStop, stationIndex } from './loop'
export type { Waypoint } from './loop'

export { yawDegrees, angleDiff } from './nav'
