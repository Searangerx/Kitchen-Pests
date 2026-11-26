// Props players carry by hand (first: the sink plug, ./chains/flood.ts). Client only. Not yet seen in-world.
// The server says who has a prop (ChainState.holder); each chain's draw calls carry(item, holder) and this file shows
// a copy of the prop standing on that player's head (the piece itself is put away meanwhile), and makes the local
// player hold it: carry_overhead_emote.glb (art/emotes/carry/build_carry.py), UPPER BODY, so they walk, run and jump
// as usual with both hands up steadying the load.
//   me        -> the copy is parented to engine.PlayerEntity (feet + facing): exact and smooth.
//   others    -> AvatarAttach to their name-tag anchor (a remote player can't be a parent). How high that anchor is
//                above the feet isn't documented, so it's measured once on my own avatar (a probe entity; the Explorer
//                writes an attached entity's place back into its Transform) and the copy is hung from it at the same
//                height as mine. No reading: TAG_HEIGHT_GUESS.
// The copy has no colliders (it must never block a click on the sink, the camera, or anyone's way).
// The emote gives way to ./crouch.ts (a full-body clip) and ./towel-emote.ts (the climb): while either is on, the load
// just rides on the head; when they let go it's put back. It's also re-triggered every EMOTE.again seconds, since a
// masked emote reports nothing when something else cuts it off (the clip is nearly still, so a restart doesn't show).
// Putting it back: F while carrying sends "putdown"; the server clears the holder and the prop is home.
// To carry another prop: add it to ITEMS, give its chain a ChainDef.carry and take / by: 'holder' presses
// (./chains/types.ts), and call carry() from its draw.
import {
  engine,
  Entity,
  inputSystem,
  InputAction,
  PointerEventType,
  TouchScreenControls,
  Transform,
  GltfContainer,
  AvatarAttach,
  AvatarAnchorPointType,
  AvatarMask,
  PlayerIdentityData,
  Tween,
  EasingFunction
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { triggerSceneEmote, stopEmote } from '~system/RestrictedActions'
import { isMobile } from '@dcl/sdk/platform'
import { room } from './chef/shared'
import { isCrouching, crouchHeadDrop } from './crouch'
import { towelClimb } from './towels'

/** seat: where the prop's origin goes, in metres above the carrier's feet (the clip's LOAD_Z in build_carry.py). */
type Item = { model: string; seat: number; yaw: number }
const ITEMS: Record<string, Item> = {
  // the plug's origin is where it seats in the drain; its stopper hangs 0.3 below, standing on the crown of the head
  'Sink Plug': { model: 'assets/Models/kitchen/sink_plug.gltf', seat: 2.22, yaw: 0 }
}
const EMOTE = { clip: 'assets/animations/carry_overhead_emote.glb', again: 4, afterOthers: 0.15 }
const POP = { seconds: 0.3, from: 0.05 } // the copy grows in on the head when it's picked up while you watch
// Changed your mind: this key (F; on mobile its button shows only while carrying) puts what you carry back where it
// lives (the server does it: "putdown", ./traps-server.ts). again: seconds before another try is sent.
const PUT_DOWN = { key: InputAction.IA_SECONDARY, again: 1, toastFor: 3 }
// the phone button's icon (Kitchen_Pests_UI_Pack icons/white/put_down.png), set the same way as ./crouch.ts sets its own
const PUT_DOWN_ICON = { tex: { $case: 'texture' as const, texture: { src: 'assets/images/ui/put_down_white.png' } } }
const TAG_HEIGHT_GUESS = 2.05 // metres from the feet to the name-tag anchor, until the probe has measured it
const PROBE = { after: 1, giveUp: 20, low: 1.2, high: 3.5 } // seconds / a believable height range

const log = (msg: string) => console.log(`[carried] ${msg}`)
// (the cast: two @dcl/ecs copies are installed, so the identical AvatarMask enums don't match as types; see ./crouch.ts)
type Mask = Parameters<typeof triggerSceneEmote>[0]['mask']
const UPPER = AvatarMask.AM_UPPER_BODY as unknown as Mask

let me = ''
const myAddress = () => {
  if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
  return me
}

type Held = { item: Item; holder: string; mine: boolean; root: Entity; model: Entity }
const held = new Map<string, Held>()
let tagHeight = TAG_HEIGHT_GUESS

/** A player in the scene by wallet (lower case): their entity and the address as the Explorer spells it. */
function playerOf(holder: string): { entity: Entity; address: string } | null {
  for (const [entity, id] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (id.address.toLowerCase() === holder) return { entity, address: id.address }
  }
  return null
}

function remove(h: Held) {
  engine.removeEntity(h.model)
  engine.removeEntity(h.root)
}

/** Show `item` (a key of ITEMS) on `holder` (a wallet, lower case), or on no one (''). live: we watched it change. */
export function carry(name: string, holder: string, live: boolean) {
  const item = ITEMS[name]
  if (!item) return
  const was = held.get(name)
  if ((was?.holder ?? '') === holder) return
  if (was) {
    remove(was)
    held.delete(name)
  }
  if (!holder) return
  const mine = holder === myAddress()
  const root = engine.addEntity()
  const model = engine.addEntity()
  const turn = Quaternion.fromEulerDegrees(0, item.yaw, 0)
  if (mine) {
    Transform.create(root, { parent: engine.PlayerEntity, position: Vector3.create(0, item.seat - crouchHeadDrop(), 0) })
    Transform.create(model, { parent: root, rotation: turn })
  } else {
    Transform.create(root, {})
    AvatarAttach.create(root, { avatarId: playerOf(holder)?.address ?? holder, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
    Transform.create(model, { parent: root, position: Vector3.create(0, item.seat - tagHeight, 0), rotation: turn })
  }
  GltfContainer.create(model, { src: item.model, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  if (live) {
    Transform.getMutable(model).scale = Vector3.create(POP.from, POP.from, POP.from)
    Tween.createOrReplace(model, {
      mode: Tween.Mode.Scale({ start: Vector3.create(POP.from, POP.from, POP.from), end: Vector3.One() }),
      duration: POP.seconds * 1000,
      easingFunction: EasingFunction.EF_EASEOUTBACK
    })
  }
  held.set(name, { item, holder, mine, root, model })
  log(`${name}: on ${mine ? 'me' : holder.slice(0, 8)}`)
}

/** Where a carried prop is right now (scene coordinates), for a draw that sends the real piece on from there. */
export function carriedAt(name: string): Vector3 | null {
  const h = held.get(name)
  if (!h) return null
  const feet = h.mine ? Transform.getOrNull(engine.PlayerEntity)?.position : playerOf(h.holder) && Transform.getOrNull(playerOf(h.holder)!.entity)?.position
  return feet ? Vector3.create(feet.x, feet.y + h.item.seat, feet.z) : null
}

/** What the local player is carrying (an ITEMS key, e.g. 'Sink Plug'), or '' (./ui.tsx shows the put-down hint). */
export function carriedByMe(): string {
  for (const [name, h] of held) if (h.mine) return name
  return ''
}

/** The local player has something on their head. */
export const carryingSomething = () => {
  for (const h of held.values()) if (h.mine) return true
  return false
}

let clock = 0
let putDownAt = -Infinity
/** I asked to put my load back a moment ago (./traps.ts: the toast then says so, not that it was lost). */
export const putDownJustNow = () => clock - putDownAt < PUT_DOWN.toastFor

/** Mobile: the put-down button is on screen only while there's something to put down (every other button as it is;
 *  ./crouch.ts makes the component and keeps what's set here). Not yet seen on a phone. */
function showPutDownButton(show: boolean) {
  if (!isMobile()) return
  const cur = TouchScreenControls.getOrNull(engine.RootEntity)
  if (!cur) return
  const others = cur.touchInputs.filter((t) => t.inputAction !== PUT_DOWN.key).map((t) => ({ ...t }))
  TouchScreenControls.createOrReplace(engine.RootEntity, {
    hideJoystick: cur.hideJoystick,
    hideCrosshair: cur.hideCrosshair,
    mainAction: cur.mainAction,
    touchInputs: [...(others as any[]), { inputAction: PUT_DOWN.key, hide: !show, icon: PUT_DOWN_ICON }]
  })
}

export function setupCarried() {
  // ---- how high is the name-tag anchor? measured on my own avatar, once ----
  let probe: Entity | null = engine.addEntity()
  Transform.create(probe, {})
  AvatarAttach.create(probe, { anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
  let probed = 0

  // ---- the local player's arms ----
  let playing = false
  let since = 0 // seconds since the clip was last (re)started
  let othersFor = 0 // seconds the crouch / climb clips have been off
  let buttonShown = false

  const play = () => {
    playing = true
    since = 0
    triggerSceneEmote({ src: EMOTE.clip, loop: true, mask: UPPER }).catch((e) => log(`play failed: ${e}`))
  }

  engine.addSystem((dt) => {
    if (probe !== null) {
      probed += dt
      const at = Transform.getOrNull(probe)?.position
      const feet = Transform.getOrNull(engine.PlayerEntity)?.position
      if (at && feet && probed >= PROBE.after) {
        // written back relative to the local player; if a client ever reports the scene position, take my feet off it
        const h = Math.hypot(at.x, at.z) < 1.5 ? at.y : at.y - feet.y
        if (h > PROBE.low && h < PROBE.high) {
          tagHeight = h
          log(`name-tag anchor is ${h.toFixed(2)} m above the feet`)
          engine.removeEntity(probe)
          probe = null
          // anything already on someone else's head was hung with the guess: put it right
          for (const h2 of held.values()) if (!h2.mine) Transform.getMutable(h2.model).position = Vector3.create(0, h2.item.seat - tagHeight, 0)
        } else if (probed >= PROBE.giveUp) {
          log(`no name-tag reading (got ${at.y.toFixed(2)}): using ${TAG_HEIGHT_GUESS} m`)
          engine.removeEntity(probe)
          probe = null
        }
      }
    }

    since += dt
    clock += dt
    let mine: Held | null = null
    let mineName = ''
    for (const [name, h] of held) if (h.mine) (mine = h), (mineName = name)
    if (!!mine !== buttonShown) {
      buttonShown = !!mine
      showPutDownButton(buttonShown)
    }
    if (mine && clock - putDownAt >= PUT_DOWN.again && inputSystem.isTriggered(PUT_DOWN.key, PointerEventType.PET_DOWN)) {
      putDownAt = clock
      log(`${mineName}: putting it back`)
      room.send('putdown', { prop: mineName })
    }
    const others = isCrouching() || towelClimb() !== 'none'
    othersFor = others ? 0 : othersFor + dt
    if (!mine) {
      if (playing) {
        playing = false
        // (not if another clip has taken over: a stop now would cut that one off. Older mobile apps have no stopEmote:
        // the loop then ends with the player's next emote)
        if (!others && typeof stopEmote === 'function') stopEmote({}).catch((e) => log(`stop failed: ${e}`))
      }
      return
    }
    // crouching brings the head down: the load comes with it
    const y = mine.item.seat - crouchHeadDrop()
    if (Math.abs(Transform.get(mine.root).position.y - y) > 0.005) Transform.getMutable(mine.root).position = Vector3.create(0, y, 0)
    if (others) playing = false // their clip replaced ours
    else if (othersFor >= EMOTE.afterOthers && (!playing || since >= EMOTE.again)) play()
  })
}
