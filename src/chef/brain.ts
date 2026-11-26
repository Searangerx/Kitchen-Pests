// The chef's brain (moved out of ./server.ts so the plain-node simulations run exactly this). Plain code,
// no engine imports: ./server.ts feeds it ticks and client messages and copies `state` / `pose` into the synced
// ChefState / ChefPose.
// Modes:
//   routine -> walks his station loop
//   notice  -> someone was seen: he stops, turns to them, "Hm?" (break line of sight now and he shrugs it off)
//   chase   -> goes after that one player (the first he saw) until he catches them, loses them, or gives up on
//              someone he can see but can't reach (CHEF.giveUpSeconds: "I'll get YOU later!", straight back to his loop or
//              the errand he was on, no look-around; then he ignores them for CHEF.snubSeconds whatever their height,
//              fuming at them now and then, unless they're catchable: low enough and in reach of where his path ends)
//   grab    -> stands still while the caught player's own client picks them up
//   carry   -> walks them to the dish-pit window
//   toss    -> at the window; the caught client plays the wind-up and throw, then reports "thrown"
//   search  -> walks to where he last saw someone (another player, after a catch), looks around
//   slip    -> flailing in a floor hazard (ChainDef.hazard: he walked into the flood carrying the plates, or chasing;
//              a chase ends there and the chased player is free)
//   errand  -> a scripted trip (./errands.ts, built by ./chain-errands.ts). Never shown: ChefState.mode gets each
//              step's own label instead (taste, fetch, return, burn, check, reachup, bonked, fix, mop, carrystack, lure,
//              inside (hidden in the walk-in), frozen, scald, season, sneeze, blinded...). Chains start them when he
//              reaches a station (ChainDef.stops), spots a chore (ChainDef.chores), or calls him (ChainDef.summon, the
//              oven timer: answered like a lure); messes are fixed with fixErrand; lures with lureErrand.
//              A lure (or a summon) may take him off a mess fix, an older lure, or a chain errand before its point of no
//              return (Errand.yields; that one is parked and picked back up after). Never off a chase, a catch, a slip,
//              a blind act or anything past its point of no return. Two lures dealt with inside LURE.patienceWindow and
//              he fumes ("ENOUGH!") and ignores every lure for LURE.ignoreSeconds.
//              After a hit (WISE_UP) the chain's mess is a tidy errand (ChainDef.tidy: mop the flood, burner off and the
//              soup fixed, cans shelved...), started as soon as he's free again; the chain then rests clean and wise.
//              A flying player (report.air) can be grabbed up to CHEF.swatHeight; a standing one up to catchMaxHeight.
//              Once the fight is over, any lure still going (and the oven ring) is switched off (kit.quiet).
//   storm   -> enough hits: he stomps to the dining doors, ranting (STORM)
//   exit    -> shoulders through them
//   gone    -> out in the dining room, hidden; clients lay out the feast
//   gloat   -> the clock ran out: he's won, and says so
// Fight: lobby (freeplay: he's away, mode 'away', the traps are locked; players vote to start, LOBBY below) -> fight
// (he comes out of the walk-in; the trap set and hits needed from the player count, ../chains/trap-set.ts; clock
// starts) -> won (enough hits) or lost (clock ran out) -> back to the lobby after a while.
// What he holds (state.carrying) is what his errand holds, also while a chase or a lure has it parked: he keeps it in
// hand. A slip in a hazard that breaks it (the plates) empties his hands; a dropped errand puts its prop back.
import { findPath, isWalkable, clearLine, yawDegrees, angleDiff } from './nav'
import type { Point } from './nav'
import { createRunner } from './errands'
import type { ErrandIO, Errand, Runner } from './errands'
import { createChainErrands } from './chain-errands'
import { CHEF_LOOP } from './loop'
import { CHAINS, chainFor } from '../chains'
import type { ChainRules } from '../chains/rules'
import type { LureRules, Pending } from '../chains/lure-rules'
import { trapRow, pickTrapSet } from '../chains/trap-set'
import { HOLE_MOUTHS, holeMouth, holeFront } from './holes'
import type { HoleMouth } from './holes'

/** Tunables shared with the clients (./shared.ts re-exports them). */
export const CHEF = {
  walkSpeed: 9, // m/s on his routine (was 8; raised because pathing makes him walk round furniture)
  chaseSpeed: 11, // m/s (was 10); about a running avatar's pace, so hiding (not outrunning) stays the escape
  turnSpeed: 300, // degrees per second (was 240), so corners on his path cost less time
  eyeHeight: 21, // metres (the Mouse Chef's eyes at model scale 29)
  sightRange: 55, // metres
  sightHalfAngle: 40, // degrees either side of where he faces
  noticeSeconds: 1.2, // "Hm?" before he commits to a chase; break line of sight in time and he shrugs it off
  loseSeconds: 3, // unseen for this long during a chase, and he gives up and searches
  catchRadius: 10, // flat metres from his centre: his reach, so he can grab you off a worktop from the aisle
  catchMaxHeight: 22, // standing on something: he can grab you off a worktop, not off the high shelves
  // Flying (the client's report says air: gliding, riding an updraft, launched off a mousetrap; not just a hop): his
  // raised paw swats you out of the air up to here. The rig: ~28 m tall, eyes at 21, the wound-up hand
  // over his shoulder at 27 m (client.ts WINDUP_HOLD), and ReachUp takes the cans off the 28.8 m top shelf. Above it
  // you are safe; below it, in reach, you are caught like anyone else.
  swatHeight: 30,
  giveUpSeconds: 6, // in sight but out of his reach this long (the top shelf): "I'll get YOU later!"
  snubSeconds: 20, // ...and he won't start on that player again for this long (any height), unless they're catchable now
  snubFumeEvery: 7, // seconds between his fuming lines at a snubbed player he can see
  pickupSeconds: 2.4, // grab: palm down, settle, lift (the caught client plays this)
  carrySpeed: 12, // m/s while carrying you to the window
  tossTimeout: 8, // seconds at the window; if the caught client never reports landing, carry on anyway
  lookAroundSeconds: 4,
  searchMemory: 20, // seconds: how long he remembers where he saw someone else
  slipSeconds: 5
}
// His grab clips (art/chef/build_mouse_chef.py: GrabFloor, GrabTable), picked by how high the caught player stands
// (catchMaxHeight caps it). side/forward: where his palm is at the press, in metres from his feet; when he catches
// someone, the brain steps him (over GRAB.step) so that palm comes down right over them, where the bucket goes.
export const GRABS = [
  { clip: 'GrabFloor', below: 9, side: 4.3, forward: 6.35 }, // floor and low ledges: a deep squat, palm at ~4.3 m
  { clip: 'GrabTable', below: Infinity, side: 3.9, forward: 6.9 } // worktops (14.4 m): palm at ~18.2 m
  // (frame 10 of each in ./palm-track.ts, which the chef export writes)
]
export const grabFor = (y: number) => GRABS.find((g) => y < g.below) ?? GRABS[GRABS.length - 1]
// GrabStretch (2026-11-24): someone on a worktop or shelf he can't walk any closer to. He lunges and leans over the
// counter; his palm lands ~9.7 m out (frame 10 in ./palm-track.ts, vs 6.9 for GrabTable). Same beats as the others.
export const GRAB_STRETCH = { clip: 'GrabStretch', below: Infinity, side: 4.2, forward: 9.7 }

// ---- The smarter chef (2026-11-24, owner: "make the chef a bit smarter"). SMART below switches all of it. ----
// Fury: he gets angrier with every hit and as the clock runs down. 0 calm .. 1 furious. Clients work it out from the
// same synced numbers (hits, needed, timeLeft, phase) to draw his sight cone. At 1: walks 20% faster on his rounds,
// chases 10% faster, sees 10 degrees wider either side, gets suspicious 60% quicker, pauses 30% shorter at stations,
// glances over his shoulder more and hears from further off.
export const FURY = { walk: 0.2, chase: 0.1, sight: 10, fill: 0.6, pause: 0.3, finalSeconds: 60, finalBoost: 0.35 }
export function furyOf(s: { hits: number; needed: number; timeLeft: number; phase: string }) {
  if (s.phase !== 'fight') return 0
  const fromHits = s.needed > 1 ? Math.min(1, s.hits / (s.needed - 1)) : 0
  const late = s.timeLeft < FURY.finalSeconds ? FURY.finalBoost * (1 - s.timeLeft / FURY.finalSeconds) : 0
  return Math.min(1, fromHits + late)
}
/** His sight cone's half angle at this fury (the brain and the clients' cone and sight checks use it). */
export const sightHalfAngleAt = (fury: number) => CHEF.sightHalfAngle + FURY.sight * fury
// Suspicion (replaces the flat 1.2 s "Hm?"): each player he can see fills a meter, faster the closer and the nearer
// the middle of his view they are, slower crouched; flying fills it faster. Out of view it drains. At noticeAt he
// stops and peers ('notice', the "Hm?"); full, he gives chase; drained back to empty, he shrugs it off.
export const SUSPICION = {
  seconds: 1.4, // empty to full: standing, dead ahead, mid-range (rates multiply 1 / seconds)
  near: 15, // metres: within this the rate is nearRate...
  nearRate: 2.5,
  farRate: 0.45, // ...falling to this at the edge of his range
  edgeRate: 0.6, // at the edge of his cone (1 dead ahead)
  crouchRate: 0.6,
  airRate: 1.5,
  sure: 9, // metres: closer than this he's sure at once (a chase after minNotice)
  noticeAt: 0.25, // he stops and peers
  minNotice: 0.35, // seconds of "Hm?" before any chase, so the tell always shows
  forget: 0.6, // seconds unseen before it starts draining
  drain: 0.5, // per second
  maxNotice: 6 // seconds: peering this long without making up his mind, he goes to look
}
// Focus (2026-11-24 multiplayer playtest: "random players keep getting seen and pulling him off his tasks"): while he's
// on an errand (a chain's chore, a lure, carrying something) a passing glimpse fills the meter slower and needs more
// to make him stop; for a few seconds after he picks a task back up, and after he shrugs one off, only a sure sighting
// (a full meter, or someone close) breaks it; and after maxInterrupts "Hm?"s on one errand, only a sure one does.
// A "Hm?" from an errand that comes to nothing sends him straight back to the task instead of a search.
export const FOCUS = {
  fillRate: 0.5, // x the suspicion rate while on an errand
  noticeAt: 0.6, // the meter level that stops an errand (SUSPICION.noticeAt otherwise)
  graceSeconds: 3, // after picking an errand (back) up
  calmSeconds: 5, // after shrugging off a "Hm?"
  maxInterrupts: 2 // per errand, below a sure sighting
}
// Glances over his shoulder while he works at a station: a short tell (Notice), then a look behind him with his whole
// cone, then back to work. The cone swinging round is the warning.
export const GLANCE = { chance: 0.3, furyChance: 0.45, minPause: 3, after: 1.2, spread: 1.4, tell: 0.45, hold: 1.3, swing: 150 }
// Hearing (../chains/noise.ts NOISY): a noisy press within earshot while he's on his rounds: he turns toward it and goes
// to look. Not more than once per cooldown. Fury stretches his earshot.
export const HEAR = { cooldown: 15, turn: 0.9, fury: 0.3 }
// Searching: he heads for where a lost player was going (their last speed, a lead ahead), not just where they were
// last seen; and if a mouse hole he can reach is near there, he gropes into it on his way back.
export const SEARCH = { lead: 1.2, maxLead: 12, holeRadius: 20 }
// His rounds vary: each station's pause is a little longer or shorter, and now and then he walks over to where he
// last saw someone (within `memory` seconds) before carrying on.
export const ROUTE = { jitter: 0.25, detourChance: 0.3, memory: 30, detourMinDist: 15 }
// Reaching (owner, 2026-11-24): (1) shelves: someone on a worktop or shelf (minHeight up to CHEF.catchMaxHeight) that
// he can't walk close enough to, within `radius` of where his path ends, gets the GrabStretch. (2) mouse holes: he
// saw them run into a hole he can reach (mouth below catchMaxHeight, a spot in front of it he can walk to): he bends
// down for a look in, then gropes in (ReachInFloor / ReachInTable). Still within `depth` metres of the mouth at the
// clip's checkAt and he drags them out to the hole's front and grabs them as usual; deeper (the back half of the nook)
// or gone down a pipe, he comes up empty and waits by the hole a few seconds (`wait`, longer when furious).
// 2026-11-25 rework (art/chef/build_mouse_chef.py): a floor hole is side-on (sideOn: he faces along the counter with
// the hole on his right, its face `side` metres to his right and the hole's middle `forward` metres ahead of his feet);
// he puts his head on its side for a look with one eye at the hole, then tips over to his right and pushes his paw in
// edge-on, so nothing but the paw goes through the counter. The shelf tin: square to the pass, `forward` to the tin's
// mouth and `side` to its middle; he leans over the edge for a look, then reaches over the top into it.
export const STRETCH = { radius: 12.5, minHeight: 9 }
export const REACH_IN = {
  depth: 3.5, // metres in from the mouth (nooks are ~7 m deep with the wall)
  sawWithin: 14, // metres: last seen this close to the mouth, he knows they went in there
  yank: 0.6, // seconds: dragged out to the hole's front before the bucket comes down
  wait: 4,
  furyWait: 3,
  // checkAt: the frame his paw is deepest (/24); seconds: the clip's length
  floor: { clip: 'ReachInFloor', side: 12.95, forward: 0.5, sideOn: true, checkAt: 72 / 24, seconds: 94 / 24 },
  table: { clip: 'ReachInTable', side: 3.0, forward: 12.4, sideOn: false, checkAt: 56 / 24, seconds: 78 / 24 }
}
const SMART_LINES = {
  chaseFurious: ['YOU AGAIN?! Come HERE!', "THAT'S IT! No more Mr. NICE Chef!"],
  switchTarget: 'Fine! YOU, then!',
  reachIn: 'I SAW you go in there!',
  reachMiss: 'Bah! Too DEEP...',
  stakeout: "I'll WAIT. You have to come out SOMETIME...",
  yank: 'Come HERE, you!',
  peek: 'Hiding in THERE, are we?',
  heard: "Hm? What's that...?", // voiced (the intro's)
  heardLook: 'Now... WHO did that?', // voiced (the blender's)
  detour: 'Someone is in here...' // voiced (the radio's)
}
// Timing of both clips (frames / 24): hand down on the bucket (press), held there a beat (the player sees they're
// caught), hand whipped off it (release) and round under it as it's flicked up onto his palm (caught), lifted into
// CarryWalk's palm (lifted). CHEF.pickupSeconds leaves a moment after the lift. ../trap.ts moves the bucket to these.
export const GRAB = { step: 0.4, press: 10 / 24, release: 31 / 24, caught: 38 / 24, lifted: 48 / 24 }
export const FIGHT = {
  // Owner: a real time limit. ~30 s intro + 4:30 clock keeps the jam's "5 minutes, onboarding included".
  timeLimit: 270, // seconds on the clock, from the first player's end of intro
  lostSeconds: 12, // the chef's gloat and THE CHEF WINS before the kitchen resets
  // The win (2026-11-24 rework, owner: the old ending teleported everyone, then sat 45 s with no countdown and looked
  // locked up; then: "storms out through the double doors" instead of kneeling). The hit reaction plays out, then he
  // storms off (STORM): put at the back of the room (the clients' cinematic cuts there), stomps to the dining doors
  // ranting, shoulders through them and is gone. The feast follows with a countdown back to the lobby.
  // Clients' shots: ./ending.ts; the doors swing in ./doors.ts.
  feastSeconds: 25, // from his exit ('gone') to the reset (the HUD counts it down); players are free to walk the feast
  endFailsafeSeconds: 15, // won / lost this long and still not storming off / gloating (stuck mid-errand): force it
  emptySeconds: 60 // nobody in the scene this long mid-fight: reset, so the next visitor gets a fresh fight
}
// The lobby lets players explore the kitchen while late arrivals finish the intro.
// Between fights the chef is away (mode 'away', hidden on every
// screen, parked in the walk-in) and the traps are locked. Players out of their intro vote to start:
//   everyone here voted          -> the fight starts in `allVotedSeconds`
//   at least half of them voted  -> it starts in `majoritySeconds` (the rest can still vote to cut it short)
//   fewer than half (votes taken back, players arriving) -> the countdown is called off
// Players still watching the intro count as here but can't vote yet. A countdown that runs out while someone is still
// in their intro holds for them, up to `introHoldSeconds`. First guesses, to tune in-world.
export const LOBBY = {
  allVotedSeconds: 5,
  majoritySeconds: 30,
  introHoldSeconds: 30
}
// The ending (2026-11-24): he storms out through the dining doors (the "Dining Doors" group, centred x 104 in the
// front wall, z ~2.3; leaves ~11 m wide each, 30 m tall). A straight walk down the open east side of the room (no
// furniture at x 104 from z 62 to the wall), facing the doors (yaw 180: -Z).
const GIVE_UP = 'Alright! ALRIGHT! I give up! The kitchen is YOURS, you little pests!' // voiced, 6.25 s
export const STORM = {
  from: { x: 104, z: 62 }, // where he's put behind the cinematic's cut
  door: { x: 104, z: 13 }, // in front of the doors: he shoulders them here
  out: { x: 104, z: -8 }, // through them and gone (hidden from 'gone' on)
  yaw: 180,
  speed: 9, // m/s stomping (CHEF.walkSpeed): 49 m in ~5.4 s, under his 6.25 s "I give up" rant
  shoulder: 1.67, // the ShoulderDoor clip; the doors burst open at SHOULDER_HIT (./doors.ts)
  through: 7 // m/s walking out through the doors
}
// Where he stands to throw you out of the dish-pit window (opening x 127, y 18-32, z 36-52), facing it.
export const TOSS_SPOT = { x: 108, z: 44, yaw: 90 }
/** Hits to win by players present when the fight starts (owner-approved table, ../chains/trap-set.ts). */
export const hitsToWin = (players: number) => trapRow(players).hits

const REPATH_SECONDS = 0.4 // how often a chase re-plans its route to a moving human

/** What ChefState syncs (see ./shared.ts). */
export type BrainState = {
  mode: string
  target: string
  hits: number
  grabId: number
  says: string
  phase: string
  needed: number
  timeLeft: number
  startsIn: number // lobby: whole seconds until the fight starts (0: no countdown, or holding for someone's intro); won / lost: seconds until the kitchen resets to the lobby
  waitingOn: number // lobby: players here still in their intro
  present: number // lobby: players here
  ready: string // comma-separated wallets (lower case) here and out of their intro (clients stop re-sending 'ready')
  voted: string // lobby: comma-separated wallets (lower case) here that voted to start
  anim: string
  carrying: string
  hitBy: string
  snubbed: string // comma-separated wallets he's ignoring after giving up on them (their client shows a tell, no alert)
  alert: number // 0-100: how sure he is about the player he's peering at (notice), 100 in a chase
  grabSpot: string // "x,y,z" where the bucket comes down when it isn't on the player (dragged out of a hole), else ''
}
type Seen = { x: number; y: number; z: number; at: number; air: boolean; crouch?: boolean; hole?: string; deep?: number }
/** What a client reports (shared.ts room 'report'). hole/deep: the carved nook they're in and how far past the mouth. */
export type Report = { x: number; y: number; z: number; visible: boolean; air?: boolean; crouch?: boolean; hole?: string; deep?: number }
/** How high he can grab this player: anyone standing up to catchMaxHeight, anyone flying up to swatHeight. */
const reachOf = (p: { air?: boolean }) => (p.air ? CHEF.swatHeight : CHEF.catchMaxHeight)

/** His line when he gives up on an out-of-reach player, and the ones when he fumes at them later (clients play Fume). */
export const GIVE_UP_SAYS = "Grr... I'll get YOU later!"
export const FUME_LINES = [
  "Hmph! I'm IGNORING you, pest.",
  'Sit up there all day, see if I CARE!',
  "I've got a KITCHEN to run. LATER, you.",
  "Don't think I can't SEE you up there..."
]

export function createBrain(k: {
  chains: ChainRules
  lures: LureRules
  hazardPlace(id: string): { x: number; z: number; scale: number }
  resetTraps(): void
  playersHere(): number
  /** Wallets (any case) of the players here, so the lobby can tell who is still in their intro. */
  playersPresent?(): string[]
  rand?: () => number
  log?: (msg: string) => void
  startAt?: number // CHEF_LOOP index he starts at
  /** The 2026-11-24 smarts (fury, suspicion, glances, hearing, smarter search, varied rounds, reaching). Default on;
   *  the old simulations switch it off to check nothing else changed. */
  smart?: boolean
}) {
  const { chains, lures } = k
  const rand = k.rand ?? Math.random
  const SMART = k.smart ?? true
  let clock = 0
  const log = (msg: string) => (k.log ?? ((m: string) => console.log(m)))(`[SERVER chef ${clock.toFixed(1)}s] ${msg}`)

  const startIdx = k.startAt ?? 0
  const start = CHEF_LOOP[startIdx]
  const pose = { x: start.x, z: start.z, yaw: 0 }
  const state: BrainState = { mode: 'away', target: '', hits: 0, grabId: 0, says: '', phase: 'lobby', needed: 3, timeLeft: FIGHT.timeLimit, startsIn: 0, waitingOn: 0, present: 0, ready: '', voted: '', anim: '', carrying: '', hitBy: '', snubbed: '', alert: 0, grabSpot: '' }

  // ---- Brain memory ----
  const pos = { x: start.x, z: start.z }
  let grabFrom: Point = { x: 0, z: 0 } // grab: where he stepped in from...
  let grabStand: Point | null = null // ...and to (null: stays put; the way there is blocked)
  let grabYaw = 0
  let yaw = 0
  let mode = 'routine'
  let modeTime = 0 // seconds in the current mode
  // FOCUS: when he last went (back) to an errand, when a shrug's calm ends, and "Hm?"s on the current errand
  let errandSince = -Infinity
  let calmUntil = -Infinity
  let focusErrand = ''
  let interrupts = 0
  /** On a task, or peering / looking around in the middle of one. */
  const onTask = () => mode === 'errand' || errand.suspended()
  let target = '' // who he's after
  let wp = (startIdx + 1) % CHEF_LOOP.length // next waypoint
  let pauseLeft = 0
  let searchSpot: { x: number; z: number } | null = null
  let lookBase = 0 // the yaw he looks around from
  let path: Point[] = []
  let pathGoal: Point | null = null
  let repathIn = 0
  let phase = 'lobby'
  let phaseTime = 0
  let emptyTime = 0
  let clockLeft = FIGHT.timeLimit // exact seconds; state.timeLeft is this rounded up
  let lobbyLeft = -1 // exact seconds on the lobby countdown (-1: none); state.startsIn is this rounded up
  let introHeld = 0 // seconds the countdown has been held at zero for players still in their intro
  const readied = new Set<string>() // wallets (lower case) that have finished their intro (kept across fights)
  const votes = new Set<string>() // wallets (lower case) that voted to start this lobby
  let outOfReach = 0 // chase: seconds the target has been in sight but out of his reach
  const snubbed = new Map<string, number>() // players he gave up on, until this clock time (unless they're catchable)
  const fumedAt = new Map<string, number>() // when he last fumed at each snubbed player
  const seen = new Map<string, Seen>() // last time each player was visible to him
  const lastReport = new Map<string, Seen>() // last report of any kind (visible or not)
  let errand: Runner = createRunner() // the current errand, also while a chase has it suspended
  let parked: Runner | null = null // an errand a lure (or a summon) called him away from
  // ---- The smarter chef's memory (2026-11-24) ----
  const sus = new Map<string, number>() // suspicion per player, 0..1 (SUSPICION)
  const vel = new Map<string, Point>() // each player's last speed while he could see them (SEARCH.lead)
  let glanceAt: number | null = null // routine pause: glance when pauseLeft drops to this
  let glanceTo = 0 // the yaw he glances round to
  let lastHeard = -Infinity // clock of the last noise he went to look at
  let noiseSpot: Point | null = null // heard: where it came from
  let detour: Point | null = null // his rounds: a spot he'll look at before the next station (ROUTE)
  let resumeWp: number | null = null // after a detour or a noise: the stop he was heading for
  let reachHole: HoleMouth | null = null // reachin / stakeout / yank: which hole
  let reachStand: Point | null = null // ...where he kneels at it
  let reachAt = false // reachin: at the hole and reaching (else still walking there)
  let reachChecked = false // reachin: the check at the clip's checkAt is done
  let quarry = '' // search: the player he lost (still reports to him, so a hole nearby can be checked)
  let holePeeked = false // search: groped into a hole already this search
  const fury = () => (SMART ? furyOf(state) : 0)

  // Every errand the chains ask of him (./chain-errands.ts)
  const kit = createChainErrands({ chains, lures, walkSpeed: CHEF.walkSpeed, chefAt: () => ({ x: pos.x, z: pos.z }) })
  const lureIdOf = (errandId: string) => (errandId.startsWith('lure-') ? errandId.slice(5) : '')

  const holding = () => mode === 'grab' || mode === 'carry' || mode === 'toss'
  const over = () => phase === 'won' || phase === 'lost'
  /** What he has in hand: his errand's, or the parked one's while a lure has him (he keeps it). */
  const inHand = () => errand.carrying() || parked?.carrying() || ''

  function setPhase(next: string) {
    phase = next
    phaseTime = 0
    state.phase = next
  }

  const setIf = <K extends keyof BrainState>(key: K, v: BrainState[K]) => {
    if (state[key] !== v) state[key] = v
  }

  /** Between fights: he's gone (hidden on every screen), parked in the walk-in until the fight starts. */
  function goAway() {
    dropErrands()
    setMode('away', '', '')
    const home = CHEF_LOOP[0]
    pos.x = home.x
    pos.z = home.z
    yaw = home.face ? yawDegrees(home, home.face) + 180 : 0 // facing out of the walk-in, for his entrance
    path = []
    pathGoal = null
    wp = 1 % CHEF_LOOP.length
    pauseLeft = 0
  }

  /** Lobby tick: who's here, who's out of their intro, the vote and its countdown. */
  function tickLobby(dt: number, here: number) {
    const present = k.playersPresent ? k.playersPresent().map((w) => w.toLowerCase()) : []
    const n = k.playersPresent ? present.length : here
    for (const w of [...votes]) if (k.playersPresent && !present.includes(w)) votes.delete(w) // left: vote gone
    const outOfIntro = k.playersPresent ? present.filter((w) => readied.has(w)) : [...readied]
    const inIntro = Math.max(0, n - outOfIntro.length)
    setIf('present', n)
    setIf('waitingOn', inIntro)
    setIf('ready', outOfIntro.join(','))
    setIf('voted', [...votes].join(','))

    const v = votes.size
    if (n > 0 && v >= n) {
      if (lobbyLeft < 0 || lobbyLeft > LOBBY.allVotedSeconds) {
        lobbyLeft = LOBBY.allVotedSeconds
        log(`everyone voted (${v}/${n}): fight in ${LOBBY.allVotedSeconds}s`)
      }
    } else if (v > 0 && v * 2 >= n) {
      if (lobbyLeft < 0) {
        lobbyLeft = LOBBY.majoritySeconds
        log(`${v}/${n} voted: fight in ${LOBBY.majoritySeconds}s`)
      }
    } else if (lobbyLeft >= 0) {
      lobbyLeft = -1
      introHeld = 0
      log(`${v}/${n} voted: countdown called off`)
    }
    if (lobbyLeft < 0) return setIf('startsIn', 0)

    lobbyLeft = Math.max(0, lobbyLeft - dt)
    setIf('startsIn', Math.ceil(lobbyLeft))
    if (lobbyLeft > 0) return
    if (inIntro > 0 && introHeld < LOBBY.introHoldSeconds) {
      if (introHeld === 0) log(`holding for ${inIntro} player(s) still in their intro`)
      introHeld += dt
      return
    }
    startFight(inIntro > 0 ? `vote (${inIntro} still in their intro, held ${LOBBY.introHoldSeconds}s)` : `vote ${v}/${n}`)
  }

  /** The lobby is over: the trap set and hits needed from who's here, the clock. */
  function startFight(why: string) {
    const players = Math.max(1, k.playersHere())
    const row = trapRow(players)
    const set = pickTrapSet(CHAINS, row.on, rand)
    chains.setTrapSet(set, `${players} player(s)`)
    // (no station pick here: the radio picked this round's station at the reset / when the rules started, and
    // keeps it into the fight, so the music doesn't change twice round the fight start; ../chains/lure-rules.ts)
    // anything he was doing for a chain that's now off (nobody could press much before the fight): drop it
    if (errand.active() || parked) {
      dropErrands()
      if (mode === 'errand') backToRoutine()
    }
    state.needed = row.hits
    clockLeft = FIGHT.timeLimit
    state.timeLeft = FIGHT.timeLimit
    state.startsIn = 0
    state.voted = ''
    votes.clear()
    lobbyLeft = -1
    introHeld = 0
    setPhase('fight')
    // out of the walk-in, onto his rounds
    setMode('routine', "Right! Back to WORK... Hm? Why does it smell like HUMANS in here?", '')
    log(`fight! (${why}) ${players} player(s): traps ${set.join(', ')}; ${row.hits} hits to win, ${FIGHT.timeLimit}s on the clock`)
  }

  /** The clock ran out. He gloats now unless he's mid-throw; then backToRoutine does it after the toss. */
  function timeUp() {
    setPhase('lost')
    dropErrands()
    log('time up: the chef wins')
    if (!holding()) setMode('gloat', "TIME'S UP! This kitchen is MINE! Now get OUT, all of you!", '')
  }

  /** A trap landed. Plays its reaction; the surrender follows once the reaction is over (backToRoutine). */
  function scoreHit(reaction: string, says: string, chain: string) {
    setMode(reaction, says, '')
    countHit(chain)
  }

  /** The hit itself (an errand's hit step shows its own reaction). */
  function countHit(chain: string) {
    if (phase !== 'fight') {
      log(`hit by ${chain} outside the fight (${phase}): not counted`)
      return
    }
    state.hits += 1
    state.hitBy = chain
    chains.hit(chain)
    log(`hit! (${chain}) ${state.hits} / ${state.needed}`)
    if (state.hits >= state.needed) {
      setPhase('won')
      log('the humans win!')
    }
  }

  /** The win's second beat: he's put at STORM.from (the clients' cinematic has cut away from him, ./ending.ts) and
   *  storms off to the dining doors, ranting ('storm'), shoulders through them ('exit') and is gone ('gone'). */
  function surrender() {
    dropErrands()
    pos.x = STORM.from.x
    pos.z = STORM.from.z
    yaw = STORM.yaw
    path = []
    pathGoal = null
    setMode('storm', GIVE_UP, '')
  }

  /** Straight toward a point (no pathing: the storm-off route is clear, and the last stretch leaves the nav map). */
  function stepTo(to: { x: number; z: number }, speed: number, dt: number) {
    const dx = to.x - pos.x
    const dz = to.z - pos.z
    const d = Math.hypot(dx, dz)
    const step = speed * dt
    if (d <= step) {
      pos.x = to.x
      pos.z = to.z
      return true
    }
    pos.x += (dx / d) * step
    pos.z += (dz / d) * step
    return false
  }

  function newFight() {
    dropErrands() // first: a dropped errand puts its props back, then the reset clears everything
    state.hits = 0
    state.hitBy = ''
    clockLeft = FIGHT.timeLimit
    state.timeLeft = FIGHT.timeLimit
    state.startsIn = 0
    state.voted = ''
    votes.clear()
    lobbyLeft = -1
    introHeld = 0
    setPhase('lobby')
    k.resetTraps()
    seen.clear()
    lastReport.clear()
    snubbed.clear()
    fumedAt.clear()
    state.snubbed = ''
    sus.clear()
    vel.clear()
    glanceAt = null
    lastHeard = -Infinity
    detour = null
    resumeWp = null
    quarry = ''
    state.alert = 0
    state.grabSpot = ''
    log('kitchen reset: back to the lobby')
  }

  /** 'errand' leaves state.mode and says to the errand's steps (they write their own labels). */
  function setMode(next: string, says: string, who = target) {
    if (next === 'errand' && mode !== 'errand') errandSince = clock
    if (mode === 'errand' && next === 'notice') {
      const id = errand.id()
      if (id !== focusErrand) {
        focusErrand = id
        interrupts = 0
      }
      interrupts++
    }
    if (mode === 'errand' && next !== 'errand') {
      // a chase or a slip: suspend it. A lure he was answering is going again (it times out if he's away long).
      const lure = lureIdOf(errand.id())
      errand.suspend()
      if (lure) lures.release(lure, `he was interrupted (${next})`)
    }
    if (next !== 'yank' && next !== 'grab') state.grabSpot = '' // clients read it as the grab starts
    mode = next
    modeTime = 0
    path = []
    pathGoal = null
    repathIn = 0
    target = who
    outOfReach = 0
    state.target = who
    if (next === 'errand') {
      log(`-> errand ${errand.id()}`)
      return
    }
    state.mode = next
    state.says = says
    state.anim = ''
    state.carrying = inHand() // a suspended or parked errand keeps what it holds
    log(`-> ${next}${who ? ` (${who.slice(0, 8)})` : ''}${says ? `: "${says}"` : ''}`)
  }

  function startErrand(e: Errand, label?: string, says?: string) {
    errand.start(e, label, says)
    setMode('errand', '', '')
    errand.tick(0, io) // show the first step now
  }

  function dropErrands() {
    const lure = lureIdOf(errand.id())
    if (lure) lures.release(lure, 'his errand was dropped') // going again (or reset with the rest)
    errand.abandon()
    parked?.abandon()
    parked = null
    state.carrying = ''
  }

  /** Back to the errand a lure called him away from. False if there's none (or it's no longer wanted). */
  function unpark() {
    if (!parked) return false
    errand.cancel()
    errand = parked
    parked = null
    if (!errand.resume()) return false
    log(`back to the ${errand.id()}`)
    setMode('errand', '', '')
    errand.tick(0, io)
    return true
  }

  /** May a lure (p) or a summon (p null) take him now, and what happens to whatever he's doing? */
  function mayTake(p: Pending | null): 'free' | 'drop' | 'park' | null {
    if (over()) return null
    if (mode === 'routine') return 'free'
    if (mode !== 'errand' || !errand.active() || !errand.canYield()) return null // chase, catch, slip, search, past no return
    const current = lureIdOf(errand.id())
    if (current) return !p || p.pressedAt > lures.answeredAt(current) ? 'drop' : null // the newer call wins
    if (errand.id().startsWith('fix-')) return 'drop' // the mess stays; he'll spot it again
    return parked ? null : 'park' // a chain errand before its point of no return: picked back up after
  }

  function takeOff(how: 'free' | 'drop' | 'park', why: string) {
    if (how === 'drop') {
      const current = lureIdOf(errand.id())
      if (current) lures.release(current, `called away (${why})`)
      errand.abandon()
    } else if (how === 'park') {
      errand.suspend()
      parked = errand
      errand = createRunner()
      log(`parked the ${parked.id()} for the ${why}`)
    }
  }

  function backToRoutine() {
    if (phase === 'won') return surrender()
    if (phase === 'lost') {
      dropErrands()
      setMode('gloat', "TIME'S UP! This kitchen is MINE! Now get OUT, all of you!", '')
      return
    }
    // carry on from the nearest station on the loop (or, after a detour or a noise, the stop he was heading for)
    let best = 0
    let bestD = Infinity
    CHEF_LOOP.forEach((w, i) => {
      const d = Math.hypot(w.x - pos.x, w.z - pos.z)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    wp = resumeWp ?? best
    resumeWp = null
    pauseLeft = 0
    glanceAt = null
    // a lure he was answering is going again (released when he was interrupted): the newest lure going is
    // answered afresh from routine, next tick
    if (lureIdOf(errand.id()) && errand.suspended()) errand.cancel()
    // a chase or a catch interrupted an errand? pick it back up
    if (errand.resume()) {
      setMode('errand', '', '')
      errand.tick(0, io)
      return
    }
    if (!lures.pending() && !kit.summoned() && unpark()) return
    setMode('routine', '', '')
  }

  /** who: the player he lost, if any (SMART: they keep reporting, so a hole near where they vanished gets checked). */
  function startSearch(spot: { x: number; z: number } | null, says: string, who = '') {
    if (phase === 'lost') return backToRoutine() // the clock ran out mid-throw: straight to the gloat
    searchSpot = spot
    lookBase = yaw
    quarry = SMART ? who : ''
    holePeeked = false
    setMode('search', says, quarry)
  }

  // ---- Walking: every trip follows a path round the furniture (./nav.ts) ----

  /** Walk toward a point along a path; true once there. Moving goals (a chase) re-plan a few times a second. */
  function walkTo(to: { x: number; z: number }, speed: number, dt: number) {
    repathIn -= dt
    const goalMoved = !pathGoal || Math.hypot(pathGoal.x - to.x, pathGoal.z - to.z) > 1
    if ((goalMoved && repathIn <= 0) || (!path.length && Math.hypot(to.x - pos.x, to.z - pos.z) > 0.01)) {
      path = findPath(pos, to)
      pathGoal = { x: to.x, z: to.z }
      repathIn = REPATH_SECONDS
    }
    let step = speed * dt
    while (step > 0 && path.length) {
      const next = path[0]
      const dx = next.x - pos.x
      const dz = next.z - pos.z
      const d = Math.hypot(dx, dz)
      if (d > 0.01) turnTo(yawDegrees(pos, next), dt)
      if (d <= step) {
        pos.x = next.x
        pos.z = next.z
        path.shift()
        step -= d
      } else {
        pos.x += (dx / d) * step
        pos.z += (dz / d) * step
        step = 0
      }
    }
    if (path.length) return false
    // reached the end of the path: there, or as close as the furniture allows
    pathGoal = null
    return true
  }

  function turnTo(want: number, dt: number) {
    const diff = angleDiff(yaw, want)
    const step = CHEF.turnSpeed * dt
    yaw = Math.abs(diff) <= step ? want : yaw + Math.sign(diff) * step
  }

  // What the errand runner drives: the same walking and turning as everything else, and the state per step.
  const io: ErrandIO = {
    enter(step, says) {
      modeTime = 0
      path = []
      pathGoal = null
      repathIn = 0
      if (step.mode !== undefined) state.mode = step.mode
      if (says !== undefined) state.says = says
      state.anim = step.anim ?? ''
      state.carrying = inHand()
      log(`-> ${state.mode} [${errand.id()} ${errand.where()}]${says ? `: "${says}"` : ''}`)
    },
    walkTo: (spot, speed, dt) => walkTo(spot, speed ?? CHEF.walkSpeed, dt),
    face: (want, dt) => turnTo(want, dt),
    snap: (want) => {
      yaw = want
    },
    hit: (step) => countHit(step.chain),
    finish(end) {
      const next = end.then?.()
      // the runner is already clear: straight on to the next errand (not one that's parked, waiting for him)
      if (next && 'steps' in next) return startErrand(next)
      if (next && next.errand.id !== parked?.id()) return startErrand(next.errand, next.label, next.says)
      if (!over() && !lures.pending() && !kit.summoned() && unpark()) return // called off an errand: back to it
      if (end.loop && !over()) {
        wp = end.loop.wp
        pauseLeft = end.loop.pause
        setMode('routine', end.says ?? '', '')
      } else backToRoutine()
    }
  }

  /** Someone else he saw recently (for the look-around after a catch). */
  function otherSighting(except: string) {
    let best: Seen | null = null
    for (const [who, s] of seen) {
      if (who === except || clock - s.at > CHEF.searchMemory) continue
      if (!best || s.at > best.at) best = s
    }
    return best
  }

  // Someone tried a chain he's wise to: he lets them know (not more than every few seconds per chain)
  const wiseSaid = new Map<string, number>()
  function wisePress(chainId: string) {
    const def = chainFor(chainId)
    if (!def || over() || (mode !== 'routine' && mode !== 'search')) return
    if (clock - (wiseSaid.get(chainId) ?? -Infinity) < 8) return
    wiseSaid.set(chainId, clock)
    state.says = def.wise.says
    log(`wise to ${chainId}: "${def.wise.says}"`)
  }

  /** Could he grab this player right now: below his reach height and within his reach of where his walk to them ends
   *  (the chase's own path, so the middle of a worktop or a rack shelf doesn't count; the edge of a worktop does). */
  function catchable(p: { x: number; y: number; z: number; air?: boolean }) {
    if (p.y >= reachOf(p)) return false
    const route = findPath(pos, p)
    const end = route[route.length - 1] ?? pos
    return Math.hypot(p.x - end.x, p.z - end.z) < (stretchable(p) ? STRETCH.radius : CHEF.catchRadius)
  }
  /** Up on a worktop or shelf low enough for his GrabStretch (standing, not flying). */
  const stretchable = (p: { y: number; air?: boolean }) => SMART && !p.air && p.y >= STRETCH.minHeight && p.y < CHEF.catchMaxHeight

  /** A snubbed player in plain view: now and then he lets them know he's ignoring them (not over a blind act). */
  let fumes = 0
  function fume(who: string) {
    if (over() || clock - (fumedAt.get(who) ?? -Infinity) < CHEF.snubFumeEvery) return
    if (!(mode === 'routine' || mode === 'search' || (mode === 'errand' && errand.canSee()))) return
    fumedAt.set(who, clock)
    state.says = FUME_LINES[fumes++ % FUME_LINES.length]
    log(`fumes at ${who.slice(0, 8)} (ignoring them): "${state.says}"`)
  }

  // ---- The smarter chef (2026-11-24) ----

  /** His line as a chase starts: the voiced one, until he's furious. */
  let furiousLines = 0
  const chaseLine = () =>
    fury() >= 0.5 ? SMART_LINES.chaseFurious[furiousLines++ % SMART_LINES.chaseFurious.length] : 'A HUMAN?! In MY kitchen?!'

  /** The catch: steps in so the clip's pressing palm comes down right over `goal`, facing it. spot: the bucket goes
   *  there instead of on the player as clients see them (dragged out of a hole: they may not have arrived yet). */
  function startGrab(goal: { x: number; y: number; z: number }, g: { clip: string; side: number; forward: number }, who: string, spot?: { x: number; y: number; z: number }) {
    state.grabId += 1
    const flat = Math.hypot(goal.x - pos.x, goal.z - pos.z)
    const d = Math.max(0.01, flat)
    const f = flat > 0.01 ? { x: (goal.x - pos.x) / d, z: (goal.z - pos.z) / d } : { x: Math.sin((yaw * Math.PI) / 180), z: Math.cos((yaw * Math.PI) / 180) }
    const stand = { x: goal.x - f.x * g.forward - f.z * g.side, z: goal.z - f.z * g.forward + f.x * g.side }
    grabFrom = { x: pos.x, z: pos.z }
    grabStand = isWalkable(stand) && clearLine(pos, stand) ? stand : null
    grabYaw = yawDegrees({ x: 0, z: 0 }, f)
    setMode('grab', 'GOTCHA!', who)
    if (g.clip === GRAB_STRETCH.clip) state.anim = g.clip // clients pick GrabFloor / GrabTable by height themselves
    if (spot) state.grabSpot = `${spot.x.toFixed(2)},${spot.y.toFixed(2)},${spot.z.toFixed(2)}`
  }

  /** Reaching into a hole: where he stands for the clip, and which way he faces (into the hole, or along the counter
   *  with the hole on his right for a side-on clip). */
  const reachClip = (h: HoleMouth) => (h.y < GRABS[0].below ? REACH_IN.floor : REACH_IN.table)
  const reachFacing = (h: HoleMouth): Point => (reachClip(h).sideOn ? { x: h.nz, z: -h.nx } : { x: -h.nx, z: -h.nz })
  function holeStand(h: HoleMouth): Point {
    const f = reachFacing(h)
    const g = reachClip(h)
    return { x: h.x - f.x * g.forward - f.z * g.side, z: h.z - f.z * g.forward + f.x * g.side }
  }
  const reachable = new Map<string, boolean>() // the kitchen doesn't move: worked out once per hole
  function canReachInto(h: HoleMouth | undefined): h is HoleMouth {
    if (!h || h.y >= CHEF.catchMaxHeight) return false
    let ok = reachable.get(h.name)
    if (ok === undefined) {
      const stand = holeStand(h)
      const route = findPath(CHEF_LOOP[1], stand) // from his prep table: the kitchen floor
      const end = route[route.length - 1] ?? CHEF_LOOP[1]
      ok = Math.hypot(end.x - stand.x, end.z - stand.z) < 3
      reachable.set(h.name, ok)
      log(`${h.name}: ${ok ? 'he can reach into it' : 'out of his reach'}`)
    }
    return ok
  }

  function startReachIn(h: HoleMouth, who: string, says: string) {
    reachHole = h
    reachStand = holeStand(h)
    reachAt = false
    reachChecked = false
    setMode('reachin', says, who)
  }

  /** In that hole and shallow enough to be grabbed, by their latest report. */
  function inReach(who: string, h: HoleMouth) {
    const r = lastReport.get(who)
    return !!r && clock - r.at < 0.75 && r.hole === h.name && (r.deep ?? Infinity) <= REACH_IN.depth
  }

  /** A player he lost (or never saw clearly) is in a hole near where they vanished: which one, if he can reach it. */
  function holeOf(who: string, near: Point | null): HoleMouth | null {
    const r = lastReport.get(who)
    if (!r || clock - r.at > 0.75 || !r.hole) return null
    const h = holeMouth(r.hole)
    if (!canReachInto(h)) return null
    if (near && Math.hypot(near.x - h.x, near.z - h.z) > REACH_IN.sawWithin) return null
    return h
  }

  /** The nearest hole he can reach into within SEARCH.holeRadius of a spot. */
  function holeNear(p: Point) {
    let best: HoleMouth | null = null
    let bestD = SEARCH.holeRadius
    for (const h of HOLE_MOUTHS) {
      const d = Math.hypot(h.x - p.x, h.z - p.z)
      if (d < bestD && canReachInto(h)) {
        best = h
        bestD = d
      }
    }
    return best
  }

  /** Suspicion: a report says he can see this player. Fills their meter (SUSPICION); dt is the time since their last. */
  function fillSuspicion(who: string, p: Seen, dt: number) {
    const eye = { x: pos.x, y: CHEF.eyeHeight, z: pos.z }
    const dist = Math.hypot(p.x - eye.x, p.y + 1.5 - eye.y, p.z - eye.z)
    const off = Math.min(1, Math.abs(angleDiff(yaw, yawDegrees(pos, p))) / sightHalfAngleAt(fury()))
    let now = sus.get(who) ?? 0
    if (dist <= SUSPICION.sure) now = 1
    else {
      const t = Math.min(1, Math.max(0, (dist - SUSPICION.near) / (CHEF.sightRange - SUSPICION.near)))
      const rate =
        (SUSPICION.nearRate * (1 - t) + SUSPICION.farRate * t) *
        (1 - (1 - SUSPICION.edgeRate) * off) *
        (p.crouch ? SUSPICION.crouchRate : 1) *
        (p.air ? SUSPICION.airRate : 1) *
        (1 + FURY.fill * fury()) *
        (onTask() ? FOCUS.fillRate : 1)
      now = Math.min(1, now + (rate / SUSPICION.seconds) * dt)
    }
    sus.set(who, now)
    return now
  }

  /** A noisy press (../chains/noise.ts NOISY): heard from `loud` metres, further when he's furious. */
  function hear(x: number, z: number, loud: number, what: string) {
    if (!SMART || phase !== 'fight' || over()) return
    if (mode !== 'routine' && mode !== 'glance') return // busy (an errand, a chase...) or already looking
    if (clock - lastHeard < HEAR.cooldown) return
    const d = Math.hypot(x - pos.x, z - pos.z)
    if (d > loud * (1 + HEAR.fury * fury())) return
    lastHeard = clock
    noiseSpot = { x, z }
    if (resumeWp === null) resumeWp = wp
    log(`heard the ${what} (${d.toFixed(0)} m)`)
    setMode('heard', SMART_LINES.heard, '')
    state.anim = 'Notice'
  }

  /** Gave up on an out-of-reach player: someone else in plain view he CAN catch? Then them instead. */
  function switchTarget(from: string) {
    if (!SMART) return false
    for (const [who, s] of seen) {
      if (who === from || clock - s.at > 0.6 || snubbed.has(who)) continue
      if (!catchable(lastReport.get(who) ?? s)) continue
      log(`gives up on ${from.slice(0, 8)}, goes for ${who.slice(0, 8)} instead`)
      setMode('chase', SMART_LINES.switchTarget, who)
      return true
    }
    return false
  }

  // ---- Messages from clients ----
  function report(who: string, data: Report) {
    const s: Seen = { x: data.x, y: data.y, z: data.z, at: clock, air: !!data.air, crouch: !!data.crouch, hole: data.hole || '', deep: data.deep ?? 0 }
    lastReport.set(who, s)
    if (!data.visible || phase !== 'fight') return // lobby: he's away; won / lost: over
    const before = seen.get(who)
    seen.set(who, s)
    if (SMART && before && s.at - before.at > 0.05 && s.at - before.at < 1.5) {
      const dt = s.at - before.at
      const v = { x: (s.x - before.x) / dt, z: (s.z - before.z) / dt }
      const old = vel.get(who)
      vel.set(who, old ? { x: old.x * 0.4 + v.x * 0.6, z: old.z * 0.4 + v.z * 0.6 } : v)
    }
    if (SMART) return look(who, s, before ? Math.min(0.5, s.at - before.at) : 0.25)
    // gave up on them a moment ago (out of reach)? not again so soon, whatever their height, unless he could grab them
    // right now; meanwhile he lets them know he's ignoring them
    const snub = snubbed.get(who)
    if (snub !== undefined) {
      if (clock < snub && !catchable(data)) return fume(who)
      snubbed.delete(who)
      if (clock < snub) log(`${who.slice(0, 8)} is in reach now: not ignoring them any more`)
    }
    // errands: on the move he looks up; tasting, or hopping about after a hit, he doesn't
    if (mode === 'routine' || mode === 'search' || (mode === 'errand' && errand.canSee())) {
      setMode('notice', 'Hm? What was that...?', who)
    }
  }

  /** SMART sight: the snub as before, then suspicion decides between nothing yet and a "Hm?" (tick: the chase). */
  function look(who: string, s: Seen, dt: number) {
    const snub = snubbed.get(who)
    if (snub !== undefined) {
      if (clock < snub && !catchable(s)) return fume(who)
      snubbed.delete(who)
      if (clock < snub) log(`${who.slice(0, 8)} is in reach now: not ignoring them any more`)
    }
    const watching =
      mode === 'routine' || mode === 'search' || mode === 'glance' || mode === 'heard' || mode === 'stakeout' || mode === 'notice' ||
      (mode === 'errand' && errand.canSee())
    if (!watching) return
    // staring at the hole they went into: whoever shows up, he's sure
    const level = mode === 'stakeout' ? (sus.set(who, 1), 1) : fillSuspicion(who, s, dt)
    if (mode === 'notice') {
      // peering at someone already: a surer sighting of someone else takes over
      if (who !== target && level > (sus.get(target) ?? 0) + 0.3) {
        target = who
        state.target = who
        log(`peers at ${who.slice(0, 8)} instead`)
      }
      return
    }
    if (level < 1) {
      // FOCUS: below a sure sighting, a task (and a fresh shrug) keeps his attention
      if (mode === 'errand') {
        if (level < FOCUS.noticeAt || clock - errandSince < FOCUS.graceSeconds) return
        if (errand.id() === focusErrand && interrupts >= FOCUS.maxInterrupts) return
      }
      if (clock < calmUntil) return
    }
    if (level >= SUSPICION.noticeAt) setMode('notice', 'Hm? What was that...?', who)
  }

  function ready(who: string, skipped: boolean) {
    log(`ready: ${who.slice(0, 8)}${skipped ? ' (skipped the intro)' : ''}`)
    readied.add(who.toLowerCase())
  }

  /** A lobby vote to start (on), or taking it back. Only from players out of their intro. */
  function vote(who: string, on: boolean) {
    const w = who.toLowerCase()
    if (phase !== 'lobby') return
    readied.add(w) // voting means they're out of their intro (their 'ready' may still be on its way)
    if (on === votes.has(w)) return
    if (on) votes.add(w)
    else votes.delete(w)
    log(`vote: ${w.slice(0, 8)} ${on ? 'votes to start' : 'takes their vote back'} (${votes.size} vote(s))`)
  }

  function thrown(who: string) {
    if (!holding() || who !== target) return
    const other = otherSighting(target)
    startSearch(other, other ? 'Now where did the OTHER one go...' : 'And STAY out!')
  }

  // ---- The brain ----
  function tick(dt: number) {
    clock += dt
    modeTime += dt
    phaseTime += dt
    // players he's ignoring: the list clients read (no hunted alert for them; a tell instead)
    for (const [who, until] of snubbed) if (clock >= until) snubbed.delete(who)
    const snubList = [...snubbed.keys()].join(',')
    if (snubList !== state.snubbed) state.snubbed = snubList

    // ---- The fight's lifecycle ----
    const here = k.playersHere()
    emptyTime = here > 0 ? 0 : emptyTime + dt
    if (phase === 'lobby') {
      tickLobby(dt, here)
    } else if (phase === 'fight' && emptyTime > FIGHT.emptySeconds) {
      newFight()
      goAway()
    } else if (phase === 'fight') {
      clockLeft = Math.max(0, clockLeft - dt)
      state.timeLeft = Math.ceil(clockLeft)
      if (clockLeft <= 0) timeUp()
    } else if (phase === 'lost') {
      // the gloat, counted down to the lobby (a throw he was in the middle of finishes first, unless it hangs)
      if (mode !== 'gloat' && phaseTime > FIGHT.endFailsafeSeconds) {
        log(`lost but still ${mode} after ${FIGHT.endFailsafeSeconds}s: straight to the gloat`)
        dropErrands()
        setMode('gloat', "TIME'S UP! This kitchen is MINE! Now get OUT, all of you!", '')
      }
      setIf('startsIn', mode === 'gloat' ? Math.max(1, Math.ceil(FIGHT.lostSeconds - modeTime)) : 0)
      if (mode === 'gloat' && modeTime > FIGHT.lostSeconds) {
        newFight()
        goAway()
      }
    } else if (phase === 'won') {
      // the hit reaction, then he storms out through the dining doors, the feast, the lobby
      if (!['storm', 'exit', 'gone'].includes(mode) && phaseTime > FIGHT.endFailsafeSeconds) {
        log(`won but still ${mode} after ${FIGHT.endFailsafeSeconds}s: storming off now`)
        surrender()
      }
      setIf('startsIn', mode === 'gone' ? Math.max(1, Math.ceil(FIGHT.feastSeconds - modeTime)) : 0)
      if (mode === 'gone' && modeTime > FIGHT.feastSeconds) {
        newFight()
        goAway()
      }
    }
    if (phase === 'lobby') {
      // he's away (also right after a reset this tick): nothing else runs; chains and lures are paused too
      // (../traps-server.ts gates them on the fight)
      pose.x = pos.x
      pose.z = pos.z
      pose.yaw = yaw
      return
    }

    // floor hazards (ChainDef.hazard): walking INTO one in the wrong state (the flood: carrying the plates, or
    // chasing) is a slip and a hit. A chase ends there: the target is cleared, so nobody's still hunted.
    const carryingNow = state.carrying
    for (const id of chains.stepIn(pos, k.hazardPlace)) {
      const hazard = chainFor(id)?.hazard
      if (!hazard || over() || mode === 'slip' || !hazard.trips({ carrying: carryingNow, mode })) continue
      log(`stepped into the ${id} hazard (${mode}${carryingNow ? `, carrying ${carryingNow}` : ''})`)
      chains.slipped(id, carryingNow)
      if (hazard.breaks?.(carryingNow)) errand.letGo() // smashed: his hands are empty
      scoreHit('slip', hazard.says(carryingNow), id)
      break
    }

    // the fight is over: nothing is left going (a lure or the oven ring would never time out now)
    if (over()) kit.quiet('the fight is over')

    // a chain calling him over (the oven timer) beats a lure; either is answered if he's free enough, else it waits
    const call = !over() ? kit.summoned() : null
    const callHow = call && errand.id() !== call.errand.id && parked?.id() !== call.errand.id ? mayTake(null) : null
    if (call && callHow) {
      takeOff(callHow, `${call.chain} summons`)
      log(`${call.chain} calls him: ${call.errand.id}`)
      startErrand(call.errand, call.label)
    } else {
      const pending = lures.pending()
      const take = pending && !call ? mayTake(pending) : null
      if (pending && take) {
        takeOff(take, pending.id)
        lures.answer(pending.id)
        startErrand(kit.lureTrip(pending))
      } else if (mode === 'routine' && parked && !pending && !call && !over()) unpark()
    }

    // a chain that paid left its mess (ChainDef.tidy): free again, he cleans it up first, grumbling (no need to see it)
    const free = mode === 'routine' && !over() && !errand.active() && !parked
    const tidy = free && !lures.pending() && !kit.summoned() ? kit.tidyDue() : null
    // a mess in his cone on his rounds (hands empty, nothing else on): he goes and puts it right. SMART: also while
    // he looks around on a search (he went to see what the noise was: there it is)
    const looking = SMART && mode === 'search' && !searchSpot && !over() && !errand.active() && !parked
    const sight = { range: CHEF.sightRange, halfAngle: sightHalfAngleAt(fury()) }
    const spotted = (free && !tidy) || looking ? chains.spotted({ x: pos.x, z: pos.z, yaw }, sight) : null
    const chore = spotted && spotted.chore ? kit.choreFor(spotted.chore) : undefined
    if ((spotted?.mess || (spotted && chore)) && looking) resumeWp = null // found it: on from wherever the fix leaves him
    if (tidy) {
      log(`cleans up after the ${tidy.chain}: ${tidy.errand.id}`)
      startErrand(tidy.errand)
    } else if (spotted && spotted.mess) {
      log(`spotted the ${spotted.mess.id} (${spotted.id})`)
      startErrand(kit.fixFor(spotted.id, spotted.mess))
    } else if (spotted && chore) {
      log(`spotted the ${spotted.chore.id} (${spotted.id}): ${chore.id}`)
      startErrand(chore)
    } else if (mode === 'routine') {
      if (pauseLeft > 0) {
        pauseLeft -= dt
        const w = CHEF_LOOP[(wp - 1 + CHEF_LOOP.length) % CHEF_LOOP.length]
        if (w.face) turnTo(yawDegrees(w, w.face), dt)
        // a glance over his shoulder (GLANCE): the tell first, then the look
        if (glanceAt !== null && pauseLeft <= glanceAt && !over()) {
          glanceAt = null
          const face = w.face ? yawDegrees(w, w.face) : yaw
          glanceTo = face + (rand() < 0.5 ? -1 : 1) * GLANCE.swing
          setMode('glance', '', '')
          state.anim = 'Notice'
        }
      } else if (detour && !over()) {
        // something caught his eye earlier: a look over there first, then on to the stop he was heading for
        const spot = detour
        detour = null
        resumeWp = wp
        log(`detour to where he saw someone (${spot.x.toFixed(0)}, ${spot.z.toFixed(0)})`)
        startSearch(spot, SMART_LINES.detour)
      } else {
        const w = CHEF_LOOP[wp]
        if (walkTo(w, CHEF.walkSpeed * (1 + FURY.walk * fury()), dt)) {
          wp = (wp + 1) % CHEF_LOOP.length
          arrivals.push({ label: w.label ?? '', t: clock, parked: !!parked })
          if (arrivals.length > 200) arrivals.splice(0, 100)
          // a chain wants something done here (ChainDef.stops)? Not while another errand is parked for a lure.
          const begin = parked || over() ? null : kit.atStation(w.label)
          if (begin) {
            log(`at ${w.label}: ${begin.errand.id}${begin.label ? ` from '${begin.label}'` : ''}`)
            startErrand(begin.errand, begin.label, begin.says)
          } else if (w.pause) {
            pauseLeft = w.pause
            if (SMART) {
              const f = fury()
              pauseLeft = w.pause * (1 + (rand() * 2 - 1) * ROUTE.jitter) * (1 - FURY.pause * f)
              glanceAt = null
              if (pauseLeft >= GLANCE.minPause && rand() < GLANCE.chance + GLANCE.furyChance * f)
                glanceAt = Math.max(0.8, pauseLeft - GLANCE.after - rand() * GLANCE.spread)
              // now and then, a look at where he last saw someone on his way to the next stop
              const last = otherSighting('')
              if (last && clock - last.at < ROUTE.memory && Math.hypot(last.x - pos.x, last.z - pos.z) > ROUTE.detourMinDist && rand() < ROUTE.detourChance)
                detour = { x: last.x, z: last.z }
            }
          }
        }
      }
    } else if (mode === 'errand') {
      if (errand.active()) errand.tick(dt, io)
      else backToRoutine() // dropped from outside (a reset): carry on
    } else if (mode === 'notice' && SMART) {
      const s = seen.get(target)
      if (s) turnTo(yawDegrees(pos, s), dt)
      const level = sus.get(target) ?? 0
      if (level >= 1 && modeTime >= SUSPICION.minNotice && s && clock - s.at < 0.6) setMode('chase', chaseLine(), target)
      else if (level <= 0 || modeTime >= SUSPICION.maxNotice) {
        calmUntil = clock + FOCUS.calmSeconds
        // interrupted a task for nothing: straight back to it (FOCUS), not a look around
        if (errand.suspended()) backToRoutine()
        else startSearch(s ? { x: s.x, z: s.z } : null, 'Hm. Must have imagined it.') // a voiced line (2026-11-25)
      }
    } else if (mode === 'notice') {
      const s = seen.get(target)
      if (s) turnTo(yawDegrees(pos, s), dt)
      if (modeTime >= CHEF.noticeSeconds) {
        // still in view right at the end? then it's a chase
        if (s && clock - s.at < 0.6) setMode('chase', 'A HUMAN?! In MY kitchen?!', target)
        else startSearch(s ? { x: s.x, z: s.z } : null, 'Hm. Must have imagined it.') // a voiced line (2026-11-25)
      }
    } else if (mode === 'chase') {
      const s = seen.get(target)
      const r = lastReport.get(target)
      // SMART: they vanished into a mouse hole right by where he last saw them: after them, paw first
      const hole = SMART && s && clock - s.at > 0.4 ? holeOf(target, s) : null
      if (hole) {
        log(`${target.slice(0, 8)} ran into ${hole.name}`)
        startReachIn(hole, target, SMART_LINES.reachIn)
      } else if (!s || clock - s.at > CHEF.loseSeconds) {
        // SMART: he heads for where they were going, not just where they were
        let spot = s ? { x: s.x, z: s.z } : null
        const v = vel.get(target)
        if (SMART && spot && v) {
          const lead = { x: v.x * SEARCH.lead, z: v.z * SEARCH.lead }
          const len = Math.hypot(lead.x, lead.z)
          const k = len > SEARCH.maxLead ? SEARCH.maxLead / len : 1
          spot = { x: spot.x + lead.x * k, z: spot.z + lead.z * k }
        }
        startSearch(spot, 'Where did you go, you little...', target)
      } else {
        // head for where they are now (reports keep coming while chased), else where he last saw them
        const goal = r && clock - r.at < 1 ? r : s
        const arrived = walkTo(goal, CHEF.chaseSpeed * (1 + FURY.chase * fury()), dt)
        const flat = Math.hypot(goal.x - pos.x, goal.z - pos.z)
        const inSight = clock - s.at < 1
        const reach = reachOf(goal) // a flying player is swatted out of the air (CHEF.swatHeight)
        if (flat < CHEF.catchRadius && goal.y < reach && inSight) {
          startGrab(goal, grabFor(goal.y), target) // his pressing palm comes down right over them, facing them
        } else if (inSight && arrived && flat < STRETCH.radius && stretchable(goal)) {
          log(`stretches over for ${target.slice(0, 8)} (${flat.toFixed(1)} m out, ${goal.y.toFixed(1)} m up)`)
          startGrab(goal, GRAB_STRETCH, target) // up on a worktop or shelf he can't walk closer to: he leans over
        } else {
          // in sight but he can't get them: too high, or as close as the furniture lets him and still out of reach
          const stuck = inSight && (goal.y >= reach || (arrived && flat >= CHEF.catchRadius))
          outOfReach = stuck ? outOfReach + dt : 0
          if (outOfReach >= CHEF.giveUpSeconds) {
            // straight back to his loop or the errand the chase broke into (no look-around), fuming
            snubbed.set(target, clock + CHEF.snubSeconds)
            fumedAt.set(target, clock)
            state.snubbed = [...snubbed.keys()].join(',')
            log(`gave up on ${target.slice(0, 8)}: out of reach; ignoring them for ${CHEF.snubSeconds} s`)
            if (!switchTarget(target)) {
              backToRoutine()
              if (!over()) state.says = GIVE_UP_SAYS
            }
          }
        }
      }
    } else if (mode === 'grab') {
      if (grabStand) {
        const u = Math.min(1, modeTime / GRAB.step)
        const e = u * u * (3 - 2 * u)
        pos.x = grabFrom.x + (grabStand.x - grabFrom.x) * e
        pos.z = grabFrom.z + (grabStand.z - grabFrom.z) * e
      }
      turnTo(grabYaw, dt)
      if (modeTime >= CHEF.pickupSeconds) setMode('carry', 'Out you go, pest!', target)
    } else if (mode === 'carry') {
      if (walkTo(TOSS_SPOT, CHEF.carrySpeed, dt)) setMode('toss', 'AND STAY OUT!', target)
    } else if (mode === 'toss') {
      turnTo(TOSS_SPOT.yaw, dt)
      if (modeTime > CHEF.tossTimeout) {
        log('toss timed out (no landing report)')
        startSearch(null, 'Hmph.')
      }
    } else if (mode === 'search') {
      if (searchSpot) {
        if (walkTo(searchSpot, CHEF.walkSpeed * (1 + FURY.walk * fury()), dt)) {
          searchSpot = null
          lookBase = yaw
          modeTime = 0
        }
      } else {
        // look around: sweep left and right
        const t = modeTime / CHEF.lookAroundSeconds
        yaw = lookBase + Math.sin(t * Math.PI * 2) * 70
        if (modeTime >= CHEF.lookAroundSeconds) {
          // SMART: a hole he can reach near here? He gropes into it before giving up (the one they're in, if he
          // can tell from where they vanished; else the nearest)
          const known = quarry ? holeOf(quarry, seen.get(quarry) ?? null) : null
          const near = !holePeeked && !over() && quarry ? known ?? holeNear(seen.get(quarry) ?? pos) : null
          holePeeked = true
          if (near) startReachIn(near, quarry, SMART_LINES.peek)
          else backToRoutine()
        }
      }
    } else if (mode === 'glance') {
      // the tell (Notice), then round to look behind him, hold, and back to work (the routine pause turns him back)
      pauseLeft -= dt
      if (modeTime >= GLANCE.tell) {
        if (state.anim) state.anim = ''
        turnTo(glanceTo, dt)
      }
      if (modeTime >= GLANCE.tell + GLANCE.hold || over()) setMode('routine', '', '')
    } else if (mode === 'heard') {
      if (noiseSpot) turnTo(yawDegrees(pos, noiseSpot), dt)
      if (modeTime >= HEAR.turn) startSearch(noiseSpot, SMART_LINES.heardLook)
    } else if (mode === 'reachin' && reachHole && reachStand) {
      const h = reachHole
      const back = seen.get(target)
      if (!reachAt && back && clock - back.at < 0.3 && !lastReport.get(target)?.hole) {
        setMode('chase', '', target) // they came back out before he got there: after them
      } else if (!reachAt) {
        if (walkTo(reachStand, CHEF.chaseSpeed * (1 + FURY.chase * fury()), dt)) {
          reachAt = true
          modeTime = 0
          state.anim = reachClip(h).clip
        }
      } else {
        turnTo(yawDegrees({ x: 0, z: 0 }, reachFacing(h)), dt)
        if (!reachChecked && modeTime >= reachClip(h).checkAt) {
          reachChecked = true
          if (target && inReach(target, h)) {
            log(`got ${target.slice(0, 8)} in ${h.name}: dragging them out`)
            const front = holeFront(h)
            setMode('yank', SMART_LINES.yank, target)
            state.grabSpot = `${front.x.toFixed(2)},${front.y.toFixed(2)},${front.z.toFixed(2)}`
          }
        }
        if (mode === 'reachin' && modeTime >= reachClip(h).seconds) {
          log(`came up empty at ${h.name}`)
          setMode('stakeout', `${SMART_LINES.reachMiss} ${SMART_LINES.stakeout}`, target)
          state.anim = 'LookAround'
        }
      }
    } else if (mode === 'yank' && reachHole) {
      // their own client pulls them out to the hole's front (ChefState.grabSpot); then the bucket, as usual. He keeps
      // the reach's facing meanwhile, so the paw comes out of the hole it went into.
      turnTo(yawDegrees({ x: 0, z: 0 }, reachFacing(reachHole)), dt)
      if (modeTime >= REACH_IN.yank) {
        const front = holeFront(reachHole)
        startGrab(front, grabFor(front.y), target, front)
      }
    } else if (mode === 'stakeout' && reachHole) {
      turnTo(yawDegrees({ x: 0, z: 0 }, { x: -reachHole.nx, z: -reachHole.nz }), dt)
      if (modeTime >= REACH_IN.wait + REACH_IN.furyWait * fury() || over()) backToRoutine()
    } else if (mode === 'storm') {
      yaw = STORM.yaw
      if (stepTo(STORM.door, STORM.speed, dt)) setMode('exit', GIVE_UP, '') // same line: it keeps playing
    } else if (mode === 'exit') {
      yaw = STORM.yaw
      if (modeTime < STORM.shoulder) setIf('anim', 'ShoulderDoor')
      else {
        setIf('anim', '')
        if (stepTo(STORM.out, STORM.through, dt)) setMode('gone', 'Enjoy your FEAST... *sniff*', '') // from behind the doors
      }
    } else if (mode === 'gone') {
      // out in the dining room: hidden on every screen until the reset puts him in the walk-in
    } else if (mode === 'gloat') {
      yaw += 20 * dt // hands on hips, slowly surveying his kitchen
    } else if (mode === 'slip') {
      if (modeTime >= CHEF.slipSeconds) backToRoutine()
    } else if (mode !== 'errand') {
      backToRoutine() // a mode with no handler (shouldn't happen)
    }

    // suspicion drains from anyone he hasn't seen for a moment; the meter clients show is the one he's peering at
    if (SMART) {
      for (const [who, level] of sus) {
        if (clock - (seen.get(who)?.at ?? -Infinity) < SUSPICION.forget) continue
        const left = level - SUSPICION.drain * dt
        if (left > 0) sus.set(who, left)
        else sus.delete(who)
      }
      const chasing = mode === 'chase' || mode === 'grab' || mode === 'carry' || mode === 'toss' || mode === 'yank' || mode === 'reachin'
      setIf('alert', chasing ? 100 : mode === 'notice' ? Math.min(100, Math.round((sus.get(target) ?? 0) * 10) * 10) : 0)
    }

    pose.x = pos.x
    pose.z = pos.z
    pose.yaw = yaw
  }

  const arrivals: { label: string; t: number; parked: boolean }[] = []

  goAway() // the kitchen opens as a lobby: he's away until the first vote passes
  pose.x = pos.x
  pose.z = pos.z
  pose.yaw = yaw

  return {
    state,
    pose,
    tick,
    report,
    ready,
    vote,
    thrown,
    wisePress,
    hear,
    /** Presses count only during a fight (../traps-server.ts gates them, and chains only run then). */
    pressesOpen: () => phase === 'fight',
    /** Dev only (shared.ts DEV_TOOLS): skip to the win, as if the last trap just landed (a slip as the hit). */
    devWin() {
      if (phase === 'lobby') startFight('dev')
      if (phase !== 'fight') return
      dropErrands()
      state.hits = state.needed
      state.hitBy = 'dev'
      setPhase('won')
      setMode('slip', 'WHOA-OA-OA!', '')
      log('dev: the humans win!')
    },
    /** For the simulations: a peek inside (never used by the scene). */
    debug: {
      kit,
      mode: () => mode,
      suspicion: (who: string) => sus.get(who) ?? 0,
      fury,
      errand: () => errand,
      parked: () => parked,
      wp: () => wp,
      pos,
      yaw: () => yaw,
      arrivals,
      clock: () => clock,
      setPos(x: number, z: number) {
        pos.x = x
        pos.z = z
        path = []
        pathGoal = null
      },
      timeLeft: (seconds: number) => {
        clockLeft = seconds
      },
      /** Stand him at CHEF_LOOP[i], heading for the next stop (the simulations' starting point). */
      placeAt(i: number) {
        const w = CHEF_LOOP[i]
        pos.x = w.x
        pos.z = w.z
        wp = (i + 1) % CHEF_LOOP.length
        pauseLeft = 0
        path = []
        pathGoal = null
      }
    }
  }
}

export type Brain = ReturnType<typeof createBrain>
