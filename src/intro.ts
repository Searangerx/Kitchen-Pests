// Intro gate and fight hand-off, on each client (design/onboarding-timer-ui-plan.md).
// On arrival the player is frozen and the cinematic plays (./cinematic.ts). While it shows, the chef can't see
// them and the real chef is hidden on this screen (chef/client.ts reads intro.active). It ends with the player at a
// random mouse hole; then this client tells the server it's "ready" (out of the intro, so it may vote). Between
// fights the kitchen is a lobby (chef/brain.ts LOBBY): no chef, traps locked, and players vote to start the fight
// (voteToStart, from the lobby panel in ./ui.tsx). After a win or a loss everyone stays where they are and the
// kitchen goes back to the lobby (no second cinematic).
import { engine } from '@dcl/sdk/ecs'
import { freeze, unfreeze } from './freeze'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { ChefState, room } from './chef/shared'
import { playCinematic, setupCinematic } from './cinematic'

/** Read by the UI and the chef's sight check. */
export const intro = {
  active: true // the intro is showing (player frozen, invisible to the chef, real chef hidden)
}

const READY_RESEND_SECONDS = 2 // keep telling the server until ChefState.ready lists me (a message can be dropped)
const START_DELAY = 1.5 // seconds after load before the cinematic starts, so the room has a moment to appear

const log = (msg: string) => console.log(`[CLIENT intro] ${msg}`)

let wantReady = false
let skippedIntro = false

function finishIntro(skipped: boolean) {
  if (!intro.active) return
  intro.active = false
  skippedIntro = skipped
  unfreeze('intro')
  wantReady = true
  log(`intro over${skipped ? ' (skipped)' : ''}`)
}

let me = ''
const myAddress = () => {
  if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
  return me
}
const listed = (list: string) => !!list && !!myAddress() && list.split(',').includes(myAddress())

/** Lobby: my vote to start the fight, as the server last confirmed it. */
export function hasVoted(): boolean {
  for (const [, s] of engine.getEntitiesWith(ChefState)) return s.phase === 'lobby' && listed(s.voted)
  return false
}

/** Lobby: vote to start the fight, or take the vote back. The server confirms it through ChefState.voted. */
export function voteToStart(on: boolean) {
  if (intro.active || !isStateSyncronized()) return
  room.send('vote', { on })
  log(on ? 'voted to start' : 'took my vote back')
}

/** spawnAtStart: moves the player to a random mouse-hole start (index.ts knows the holes). */
export function setupIntro(spawnAtStart: () => Promise<void>) {
  setupCinematic()
  freeze('intro')

  let startIn = START_DELAY
  let resendIn = 0
  engine.addSystem((dt) => {
    if (startIn > 0) {
      startIn -= dt
      if (startIn <= 0) playCinematic(spawnAtStart, finishIntro)
    }
    if (!wantReady) return

    let st = null
    for (const [, s] of engine.getEntitiesWith(ChefState)) st = s
    if (!st) return
    if (listed(st.ready)) {
      wantReady = false // the server has me down as out of my intro
      log('server has me ready')
      return
    }
    resendIn -= dt
    if (resendIn > 0 || !isStateSyncronized()) return
    resendIn = READY_RESEND_SECONDS
    room.send('ready', { skipped: skippedIntro })
    log('sent ready')
  })
}
