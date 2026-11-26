// Chef on the Multiplayer Server (the brain itself moved to ./brain.ts so the plain-node
// simulations run exactly the same code). Server-only: called from index.ts inside isServer(). This file owns the
// synced chef entity: it ticks the brain, hands it the clients' messages, and copies its state and pose into ChefState
// (when something changed) and ChefPose (~10x a second). Modes and rules: ./brain.ts.
// Movement follows paths round the furniture (./nav.ts, map generated from the scene by art/chef/build_navgrid.mjs).
// Perception comes from the clients (they have raycasts): each sends "report" while he can see them.
// Trap payoffs are checked against the shared chain state (../traps-server.ts, rules in ../chains/).
import { engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { resetTraps, chains, lures, onWisePress, onNoisyPress, hazardPlace, gatePresses, dropCarried } from '../traps-server'
import { createBrain } from './brain'
import type { BrainState } from './brain'
import { ChefPose, ChefState, CHEF_LOOP, CHEF_SYNC_ID, DEV_TOOLS, room } from './shared'

const POSE_EVERY = 0.1 // seconds between pose writes

export function setupChefServer() {
  ChefPose.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)
  ChefState.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)

  const playersHere = () => {
    let n = 0
    for (const _ of engine.getEntitiesWith(PlayerIdentityData)) n++
    return n
  }
  const playersPresent = () => {
    const out: string[] = []
    for (const [, id] of engine.getEntitiesWith(PlayerIdentityData)) out.push(id.address)
    return out
  }
  const brain = createBrain({ chains, lures, hazardPlace, resetTraps, playersHere, playersPresent })
  gatePresses(brain.pressesOpen)
  onWisePress((chainId) => brain.wisePress(chainId))
  onNoisyPress((x, z, loud, prop) => brain.hear(x, z, loud, prop))

  const chef = engine.addEntity()
  const start = CHEF_LOOP[0]
  ChefPose.create(chef, { x: start.x, z: start.z, yaw: 0 })
  ChefState.create(chef, { ...brain.state })
  syncEntity(chef, [ChefPose.componentId, ChefState.componentId], CHEF_SYNC_ID)

  // ---- Reports from clients ----
  room.onMessage('report', (data, context) => {
    try {
      if (context) brain.report(context.from.toLowerCase(), data)
    } catch (e) {
      console.log(`[SERVER chef] report failed: ${e}`)
    }
  })
  room.onMessage('ready', (data, context) => {
    try {
      if (context) brain.ready(context.from, !!data.skipped)
    } catch (e) {
      console.log(`[SERVER chef] ready failed: ${e}`)
    }
  })
  room.onMessage('vote', (data, context) => {
    try {
      if (context) brain.vote(context.from, !!data.on)
    } catch (e) {
      console.log(`[SERVER chef] vote failed: ${e}`)
    }
  })
  room.onMessage('dev', (data) => {
    if (!DEV_TOOLS) return
    if (data.what === 'win') brain.devWin()
  })
  room.onMessage('thrown', (_data, context) => {
    try {
      if (context) brain.thrown(context.from.toLowerCase())
    } catch (e) {
      console.log(`[SERVER chef] thrown failed: ${e}`)
    }
  })

  // ---- Tick the brain, then sync what changed ----
  const keys = Object.keys(brain.state) as (keyof BrainState)[]
  let poseTimer = 0
  let grabSeen = brain.state.grabId
  engine.addSystem((dt) => {
    try {
      brain.tick(dt)
      // caught: whatever they were carrying by hand (the sink plug) goes back to where it lives
      if (brain.state.grabId !== grabSeen) {
        grabSeen = brain.state.grabId
        if (brain.state.target) dropCarried(brain.state.target, 'its carrier was caught')
      }
      const now = ChefState.get(chef)
      if (keys.some((key) => now[key] !== brain.state[key])) {
        const s = ChefState.getMutable(chef)
        for (const key of keys) if (s[key] !== brain.state[key]) (s as Record<string, unknown>)[key] = brain.state[key]
      }
      poseTimer += dt
      if (poseTimer >= POSE_EVERY) {
        poseTimer = Math.min(poseTimer - POSE_EVERY, POSE_EVERY) // keep the 10 Hz beat (= 0 drifted to ~0.13 s, and he lurched)
        const p = ChefPose.getMutable(chef)
        p.x = brain.pose.x
        p.z = brain.pose.z
        p.yaw = brain.pose.yaw
      }
    } catch (e) {
      console.log(`[SERVER chef] tick failed: ${e}`)
    }
  })

  console.log('[SERVER chef] ready')
}
