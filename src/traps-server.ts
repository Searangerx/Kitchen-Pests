// Trap chains on the Multiplayer Server (data-driven). Server-only: called from index.ts
// inside isServer(). The rules are ./chains/ (each chain's data) run by ./chains/rules.ts; this file owns the synced
// ChainState entities, takes every "press" from clients, and tells the chef's brain where each floor hazard is. The
// errands the chains ask of him are built in ./chef/chain-errands.ts.
import { engine, Entity, Transform, PlayerIdentityData } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { ChainState, WISE_UP, room } from './chef/shared'
import { CHAINS } from './chains'
import { createChainRules } from './chains/rules'
import { LURES } from './chains/lures'
import { createLureRules } from './chains/lure-rules'
import { NOISY } from './chains/noise'
import type { ChainView } from './chains/types'

let clock = 0
const log = (msg: string) => console.log(`[SERVER traps ${clock.toFixed(1)}s] ${msg}`)

const entities = new Map<string, Entity>() // chains and lures, by id (the ids don't overlap)
function write(id: string, v: ChainView) {
  const e = entities.get(id)
  if (!e) return
  const s = ChainState.getMutable(e)
  s.step = v.step
  s.flags = v.flags
  s.mess = v.mess
  s.wise = v.wise
  s.off = !!v.off
  s.holder = v.holder ?? ''
  s.seq += 1
}
export const chains = createChainRules(CHAINS, { wiseUp: WISE_UP, log, onChange: write })
/** Lures (./chains/lures.ts): the chef's brain answers them. Same ChainState sync as the chains. */
export const lures = createLureRules(LURES, { log: (msg) => log(`lure ${msg}`), onChange: write })

// Each floor hazard's centre and scale (ChainDef.hazard.piece), read from the scene; the fallbacks until then.
const hazards = new Map<string, { x: number; z: number; scale: number }>()
for (const def of CHAINS) if (def.hazard) hazards.set(def.id, { ...def.hazard.fallback })
/** Where a chain's floor hazard is (for ChainRules.stepIn). */
export const hazardPlace = (id: string) => hazards.get(id) ?? { x: 0, z: 0, scale: 0 }

let onWise: (chainId: string) => void = () => {}
let onNoise: (x: number, z: number, loud: number, prop: string) => void = () => {}
/** A noisy press (./chains/noise.ts NOISY) went through: the chef may hear it (chef/brain.ts hear). */
export function onNoisyPress(hear: (x: number, z: number, loud: number, prop: string) => void) {
  onNoise = hear
}
/** Where a pressed piece is, for its noise (null: not in the scene on the server). */
function pieceAt(name: string) {
  const e = engine.getEntityOrNullByName(name)
  const t = e === null ? null : Transform.getOrNull(e)
  return t ? t.position : null
}
let pressesOpen: () => boolean = () => true
/** Presses (chains and lures) count only while this holds (the brain: during a fight), and the chains and lures
 *  only run then: nothing carries from the waiting room into the fight, and nothing floods during the feast. */
export function gatePresses(open: () => boolean) {
  pressesOpen = open
}
/** Whatever this player is carrying by hand (the sink plug) goes back to where it lives: the chef has them. */
export function dropCarried(who: string, why: string) {
  chains.dropBy(who.toLowerCase(), why)
}
const GONE = { every: 1, misses: 3 } // seconds between checks that a prop's carrier is still in the kitchen; checks missed before it goes home
/** The brain's reaction when someone tries a chain he's already wise to. */
export function onWisePress(react: (chainId: string) => void) {
  onWise = react
}

export function setupTrapsServer() {
  ChainState.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)
  for (const def of CHAINS) {
    const e = engine.addEntity()
    ChainState.create(e, { id: def.id, ...chains.get(def.id), holder: '', seq: 0 })
    syncEntity(e, [ChainState.componentId], def.syncId)
    entities.set(def.id, e)
  }
  // lures whose pieces aren't in the scene (yet) are off: logged once, never answered, never listed
  for (const def of LURES) {
    const missing = def.pieces.filter((name) => !engine.getEntityOrNullByName(name))
    if (missing.length) lures.disable(def.id, `missing ${missing.map((m) => `"${m}"`).join(', ')}: disabled`)
    const e = engine.addEntity()
    ChainState.create(e, { id: def.id, ...lures.get(def.id), holder: '', seq: 0 })
    syncEntity(e, [ChainState.componentId], def.syncId)
    entities.set(def.id, e)
  }

  for (const def of CHAINS) {
    if (!def.hazard) continue
    const piece = engine.getEntityOrNullByName(def.hazard.piece)
    if (piece) {
      const t = Transform.get(piece)
      hazards.set(def.id, { x: t.position.x, z: t.position.z, scale: t.scale.x })
    } else {
      log(`no "${def.hazard.piece}" piece on the server; ${def.id} hazard uses its fallback position`)
    }
  }

  room.onMessage('press', (data, context) => {
    try {
      const from = context ? context.from.toLowerCase() : '' // the full wallet: a carried prop remembers who has it
      const who = from ? from.slice(0, 8) : '?'
      if (!pressesOpen()) {
        log(`${who} pressed ${data.prop}: not during a fight, ignored`)
        return
      }
      const lure = lures.press(data.prop, who)
      if (lure) {
        if (lure.result !== 'on') log(`${who} pressed ${data.prop}: lure ${lure.id} is ${lures.get(lure.id).step}`)
        return
      }
      const r = chains.press(data.prop, from)
      if (r && (r.result === 'right' || r.result === 'wrong') && NOISY[data.prop]) {
        const at = pieceAt(data.prop)
        if (at) onNoise(at.x, at.z, NOISY[data.prop], data.prop)
      }
      if (!r) log(`${who} pressed "${data.prop}": not a chain or lure prop`)
      else if (r.result === 'ignored') log(`${who} pressed ${data.prop}: nothing to do at ${r.id} ${chains.get(r.id).step}`)
      else if (r.result === 'wise') onWise(r.id)
      else if (r.result === 'off') log(`${who} pressed ${data.prop}: ${r.id} is not part of this fight`)
    } catch (e) {
      log(`press failed: ${e}`)
    }
  })

  // a carrier changed their mind (F, ./carried.ts): what they have goes back where it lives, free for anyone
  room.onMessage('putdown', (data, context) => {
    try {
      const from = context ? context.from.toLowerCase() : ''
      if (from && pressesOpen()) chains.dropBy(from, `its carrier put the ${data.prop} back`)
    } catch (e) {
      log(`putdown failed: ${e}`)
    }
  })

  let goneCheck = 0
  const missed = new Map<string, number>() // carrier -> checks in a row they weren't in the scene
  engine.addSystem((dt) => {
    try {
      clock += dt
      if (!pressesOpen()) return
      chains.tick(dt)
      lures.tick(dt)
      // each chain's countdown and each lure's rest, in whole seconds, for players who arrive mid-step (no seq bump:
      // not a change)
      const showLeft = (id: string, seconds: number) => {
        const e = entities.get(id)
        const left = Math.ceil(seconds)
        if (e && ChainState.get(e).left !== left) ChainState.getMutable(e).left = left
      }
      for (const def of CHAINS) showLeft(def.id, chains.stepLeft(def.id))
      for (const def of LURES) if (lures.has(def.id)) showLeft(def.id, lures.restLeft(def.id))
      // someone carrying a prop has left the kitchen: it goes home
      goneCheck -= dt
      if (goneCheck <= 0) {
        goneCheck = GONE.every
        const carrying = chains.holders()
        const here = new Set<string>()
        if (carrying.length) for (const [, id] of engine.getEntitiesWith(PlayerIdentityData)) here.add(id.address.toLowerCase())
        for (const who of [...missed.keys()]) if (!carrying.includes(who) || here.has(who)) missed.delete(who)
        for (const who of carrying) {
          if (here.has(who)) continue
          const n = (missed.get(who) ?? 0) + 1
          missed.set(who, n)
          if (n >= GONE.misses) {
            missed.delete(who)
            chains.dropBy(who, 'its carrier left the kitchen')
          }
        }
      }
    } catch (e) {
      log(`tick failed: ${e}`)
    }
  })
  log('ready')
}

/** A new fight: every chain back to its first step, messes and wise cleared; every lure idle. */
export function resetTraps() {
  chains.resetAll()
  lures.resetAll()
}
