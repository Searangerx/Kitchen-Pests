// Roof easter egg, server side: keeps the list of ROOF RATs (players who touched the flag on the roof)
// in one synced entity. Called from index.ts inside isServer(). The list lasts as long as the server does.
import { engine } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { RoofRats, ROOF_SYNC_ID, room } from './chef/shared'

const MAX_RATS = 200 // plenty for a jam scene; keeps the synced string small

export function setupRoofServer() {
  RoofRats.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)
  const e = engine.addEntity()
  RoofRats.create(e, { wallets: '' })
  syncEntity(e, [RoofRats.componentId], ROOF_SYNC_ID)

  room.onMessage('roofrat', (_data, context) => {
    try {
      if (!context) return
      const who = context.from.toLowerCase()
      const list = RoofRats.get(e).wallets.split(',').filter((w) => w)
      if (list.includes(who) || list.length >= MAX_RATS) return
      list.push(who)
      RoofRats.getMutable(e).wallets = list.join(',')
      console.log(`[SERVER roof] ${who} is a roof rat (${list.length})`)
    } catch (err) {
      console.log(`[SERVER roof] roofrat failed: ${err}`)
    }
  })
}
