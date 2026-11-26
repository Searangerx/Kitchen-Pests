// Roof easter egg: what happens on the kitchen's exterior roof, for players who parkour up from the alley.
// Models: art/p4_roof.py (deck, vent fan, camp, diary, flag, flame, nest) and art/pigeon/scripts/split_roof.py
// (the Mecha Pigeon in two parts). Entities live in main.composite and are found by name, so they can be moved in the
// Creator Hub. Client only; the ROOF RAT list is kept by the Multiplayer Server (./roof-server.ts).
//   fence   invisible walls round all four scene edges, up to 112 m: you can reach the roof but not leave the scene
//   pigeon  "Mecha Pigeon" roosts in "Roof Nest", breathing. Come close and it wakes: its head ("Mecha Pigeon Head")
//           follows you in little pigeon jerks. E on it: it says something.
//   vent    E on "Roof Vent Fan": your camera drops into the hood duct and watches the chef cook. E / F / jump: back out.
//   diary   E on "Roof Diary": a random page of ./roof-diary.ts. E (looking at it) next page, F previous, walk away
//           or the ✕ to close. The page UI is drawn by ./ui.tsx (RoofLayer) from `roof`.
//   flag    E on "Roof Flag": you're a ROOF RAT. Everyone in the scene sees the plate over your nametag.
//   fire    "Roof Camp Flame" flickers.
//   detail  "Roof Details" (condenser, pipes, drains, hatch, dish) is static; "Roof Condenser Fan" spins.
// All numbers are first guesses; nothing here has been seen in-world yet.
import {
  engine,
  Entity,
  Transform,
  MeshCollider,
  ColliderLayer,
  pointerEventsSystem,
  InputAction,
  inputSystem,
  PointerEventType,
  VirtualCamera,
  MainCamera,
  VisibilityComponent,
  Tween,
  TweenSequence,
  TweenLoop,
  EasingFunction,
  TextShape,
  Billboard,
  BillboardMode,
  AvatarNametag,
  PlayerIdentityData
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { ChefPose, ChefState, RoofRats, room } from './chef/shared'
import { DIARY } from './roof-diary'
import { intro } from './intro'
import { freeze, unfreeze, frozenBy } from './freeze'
import { burst } from './fx'
import { sfx } from './sfx'

// ---- Tunables ----
const ROOF_Y = 49 // you're "on the roof" above this (the deck top is y 50)
const SHELL = { x0: 0, x1: 128, z0: 0, z1: 96 } // the kitchen's footprint (the roof)
// Scene edges are x 0..144, z 0..96 (9 x 6 parcels). Height limit for 54 parcels is log2(55) * 20 = 115.6 m.
// Players walked through a 112 m fence placed 5 cm from the scene edge during testing. These
// numbers copy the alley's own walls, which do (art/p_alley.py: 100 m tall, 15+ cm in from the edge).
const FENCE = { top: 99.9, inset: 0.3, thick: 0.25, sceneX: 144, sceneZ: 96 }
const PIGEON = {
  wake: 40, // m from the pigeon (on the roof) before it wakes
  sleepAfter: 6, // s after you leave before it settles again
  sleepPitch: 28, // degrees the head is tucked down while asleep...
  sleepYaw: 30, // ...and turned to one side
  yawLimit: 80, // the neck turns this far either way
  pitchLimit: 30,
  jerk: [0.25, 0.9] as [number, number], // seconds between head moves (pigeons don't turn smoothly)
  jitter: 6, // degrees of fidget added to each move
  snap: 20, // how fast the head reaches each new angle (1/s)
  breathe: { seconds: 2.4, scale: Vector3.create(1.018, 1.03, 1.018) },
  collider: { pos: Vector3.create(0, 0.4, 0), size: Vector3.create(0.85, 0.78, 0.62) }, // in the model's 1 m units
  bubbleUp: 10, // m above the body entity for the speech bubble (head top is ~8.6 up; 8 hid it inside the head)
  bubbleSeconds: 4
}
const PIGEON_LINES = [
  'Coo.',
  'COO.',
  '...coo?',
  '*whirr* ...coo.',
  'Rrrr-COO. SYSTEMS NOMINAL.',
  'Coo. (Target acquired.)',
  'COO-UPDATE-INSTALLING...',
  '*bweeep*',
  'Coo coo. Coo. (Go away.)',
  'Do not poke the pigeon. Coo.'
]
const VENT = {
  reach: 9,
  cam: Vector3.create(91, 36.5, 88), // just under the hood (centre y 40, rim plate y 37.8..38.4; above it the rim blocks the view)
  lookHeight: 14, // looks at the chef's chest
  idleLook: Vector3.create(64, 8, 60), // if there's no chef yet
  fov: 70,
  blendIn: 0.7,
  minSeconds: 0.4, // before a key can end it (the E that started it)
  maxSeconds: 60,
  follow: 4 // how fast the look point chases the chef (1/s)
}
const CONDENSER_SPIN = 240 // degrees a second for the condenser fan's blades
const GLOW_NEAR = 14 // m: the fan and diary outline themselves when you're this close (and on the roof)
const DIARY_REACH = 7
const DIARY_CLOSE = 9 // walk further than this from it and the diary closes
const FLAG_REACH = 7
const RAT_LABEL = 'ROOF RAT'
const RAT_COLORS = { label: Color3.create(0.15, 0.1, 0.03), background: Color3.create(1, 0.78, 0.2) }

// ---- State read by ./ui.tsx ----
export const roof = {
  diaryOpen: false,
  page: 0,
  peeking: false
}
/** ./ui.tsx fills these in (keeps ui -> roof one-way). */
export const roofHooks = {
  toast: (_title: string, _sub: string) => {}
}

const log = (msg: string) => console.log(`[CLIENT roof] ${msg}`)
const find = (name: string) => engine.getEntityOrNullByName(name)
const phase = () => {
  for (const [, s] of engine.getEntitiesWith(ChefState)) return s.phase
  return ''
}
const ending = () => ['won', 'lost'].includes(phase())

function playerPos(): Vector3 | null {
  const t = Transform.getOrNull(engine.PlayerEntity)
  return t ? t.position : null
}
function onRoof(p: Vector3) {
  return p.y > ROOF_Y && p.x > SHELL.x0 && p.x < SHELL.x1 && p.z > SHELL.z0 && p.z < SHELL.z1
}
function worldPos(e: Entity): Vector3 | null {
  const t = Transform.getOrNull(e)
  if (!t) return null
  if (!t.parent) return t.position
  const p = worldPos(t.parent)
  const pt = Transform.getOrNull(t.parent)
  if (!p || !pt) return t.position
  return Vector3.add(p, Vector3.rotate(Vector3.multiply(t.position, pt.scale), pt.rotation))
}
const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
function setVisible(e: Entity | null, v: boolean) {
  if (!e) return
  const now = VisibilityComponent.getOrNull(e)
  if (now && now.visible === v) return
  VisibilityComponent.createOrReplace(e, { visible: v })
}

// ---- Fence: invisible walls on the scene's edges (the alley's own walls stop at 100 m, the kitchen's at 48) ----
function buildFence() {
  const { top, inset, thick, sceneX, sceneZ } = FENCE
  const walls: [number, number, number, number][] = [
    // centre x, centre z, size x, size z
    [inset + thick / 2, sceneZ / 2, thick, sceneZ - 2 * inset], // west (the kitchen's left wall side)
    [sceneX - inset - thick / 2, sceneZ / 2, thick, sceneZ - 2 * inset], // east (behind the alley's far wall)
    [sceneX / 2, inset + thick / 2, sceneX - 2 * inset, thick], // south (front)
    [sceneX / 2, sceneZ - inset - thick / 2, sceneX - 2 * inset, thick] // north (back, the fire escape end)
  ]
  for (const [x, z, sx, sz] of walls) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(x, top / 2, z), scale: Vector3.create(sx, top, sz) })
    MeshCollider.setBox(e, ColliderLayer.CL_PHYSICS)
  }
}

// ---- Pigeon ----
type Pigeon = {
  body: Entity
  head: Entity
  baseYaw: number
  awake: boolean
  awayFor: number
  nextMove: number
  target: { yaw: number; pitch: number }
  now: { yaw: number; pitch: number }
  bubble: Entity
  bubbleLeft: number
  lastLine: number
}
let pigeon: Pigeon | null = null

function setupPigeon(): Pigeon | null {
  const body = find('Mecha Pigeon')
  const head = find('Mecha Pigeon Head')
  if (!body || !head) {
    log('no pigeon in the scene')
    return null
  }
  const bt = Transform.get(body)
  const baseYaw = Quaternion.toEulerAngles(bt.rotation).y
  // breathing: a slow scale yoyo round the editor's scale
  const s = bt.scale
  Tween.createOrReplace(body, {
    mode: Tween.Mode.Scale({ start: s, end: Vector3.multiply(s, PIGEON.breathe.scale) }),
    duration: PIGEON.breathe.seconds * 1000,
    easingFunction: EasingFunction.EF_EASESINE
  })
  TweenSequence.createOrReplace(body, { sequence: [], loop: TweenLoop.TL_YOYO })
  // an invisible box to bump into and to poke (the model itself has no collisions)
  const col = engine.addEntity()
  Transform.create(col, { parent: body, position: PIGEON.collider.pos, scale: PIGEON.collider.size })
  MeshCollider.setBox(col, ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER)
  pointerEventsSystem.onPointerDown(
    { entity: col, opts: { button: InputAction.IA_PRIMARY, hoverText: 'Poke the pigeon', maxDistance: 14 } },
    () => pokePigeon()
  )
  const bubble = engine.addEntity()
  Transform.create(bubble, { position: Vector3.add(bt.position, Vector3.create(0, PIGEON.bubbleUp, 0)) })
  TextShape.create(bubble, {
    text: '',
    fontSize: 4,
    textColor: Color4.create(1, 0.95, 0.75, 1),
    outlineWidth: 0.2,
    outlineColor: Color4.Black()
  })
  Billboard.create(bubble, { billboardMode: BillboardMode.BM_Y })
  setVisible(bubble, false)
  const asleep = { yaw: PIGEON.sleepYaw, pitch: PIGEON.sleepPitch }
  Transform.getMutable(head).rotation = Quaternion.fromEulerDegrees(asleep.pitch, asleep.yaw, 0)
  return { body, head, baseYaw, awake: false, awayFor: 0, nextMove: 0, target: { ...asleep }, now: { ...asleep }, bubble, bubbleLeft: 0, lastLine: -1 }
}

function pokePigeon() {
  const pg = pigeon
  if (!pg) return
  pg.awake = true
  pg.awayFor = 0
  pg.nextMove = 0 // turn to look at whoever poked it, now
  let i = Math.floor(Math.random() * PIGEON_LINES.length)
  if (i === pg.lastLine) i = (i + 1) % PIGEON_LINES.length
  pg.lastLine = i
  TextShape.getMutable(pg.bubble).text = PIGEON_LINES[i]
  pg.bubbleLeft = PIGEON.bubbleSeconds
  setVisible(pg.bubble, true)
  const at = worldPos(pg.head)
  if (at) sfx('knob_click', at, { volume: 0.8, pitch: 0.6 })
}

function stepPigeon(dt: number, p: Vector3 | null) {
  const pg = pigeon
  if (!pg) return
  const bt = Transform.getOrNull(pg.body)
  if (!bt) return
  if (pg.bubbleLeft > 0) {
    pg.bubbleLeft -= dt
    if (pg.bubbleLeft <= 0) setVisible(pg.bubble, false)
  }
  const near = !!p && onRoof(p) && flat(p, bt.position) < PIGEON.wake
  if (near) {
    pg.awake = true
    pg.awayFor = 0
  } else if (pg.awake) {
    pg.awayFor += dt
    if (pg.awayFor > PIGEON.sleepAfter) pg.awake = false
  }
  pg.nextMove -= dt
  if (pg.nextMove <= 0) {
    pg.nextMove = PIGEON.jerk[0] + Math.random() * (PIGEON.jerk[1] - PIGEON.jerk[0])
    const j = () => (Math.random() * 2 - 1) * PIGEON.jitter
    const hp = worldPos(pg.head)
    if (pg.awake && p && hp) {
      const eye = Vector3.add(p, Vector3.create(0, 1.5, 0))
      const yawWorld = (Math.atan2(eye.x - hp.x, eye.z - hp.z) * 180) / Math.PI
      const pitch = (-Math.atan2(eye.y - hp.y, flat(eye, hp)) * 180) / Math.PI
      pg.target = {
        yaw: clamp(wrap(yawWorld - pg.baseYaw) + j(), -PIGEON.yawLimit, PIGEON.yawLimit),
        pitch: clamp(pitch + j() * 0.5, -PIGEON.pitchLimit, PIGEON.pitchLimit)
      }
    } else {
      // asleep: head tucked, the odd twitch
      pg.target = { yaw: PIGEON.sleepYaw + j() * 0.4, pitch: PIGEON.sleepPitch + j() * 0.3 }
      pg.nextMove += 1.5
    }
  }
  const k = 1 - Math.exp(-PIGEON.snap * dt)
  pg.now.yaw += (pg.target.yaw - pg.now.yaw) * k
  pg.now.pitch += (pg.target.pitch - pg.now.pitch) * k
  Transform.getMutable(pg.head).rotation = Quaternion.fromEulerDegrees(pg.now.pitch, pg.now.yaw, 0)
}

// ---- Vent peek ----
let ventCam: Entity | null = null
let ventLook: Entity | null = null
let peekFor = 0

function chefSpot(): Vector3 | null {
  for (const [, pose] of engine.getEntitiesWith(ChefPose)) return Vector3.create(pose.x, VENT.lookHeight, pose.z)
  return null
}

function startPeek() {
  if (roof.peeking || intro.active || ending() || frozenBy()) return
  const mc = MainCamera.getOrNull(engine.CameraEntity)
  if (mc && mc.virtualCameraEntity !== undefined) return // something else (a cinematic shot) has the camera
  if (!ventCam || !ventLook) {
    ventLook = engine.addEntity()
    Transform.create(ventLook, { position: chefSpot() ?? VENT.idleLook })
    ventCam = engine.addEntity()
    Transform.create(ventCam, { position: VENT.cam })
    VirtualCamera.create(ventCam, {
      lookAtEntity: ventLook,
      fov: VENT.fov,
      defaultTransition: { transitionMode: VirtualCamera.Transition.Time(VENT.blendIn) }
    })
  } else {
    Transform.getMutable(ventLook).position = chefSpot() ?? VENT.idleLook
  }
  roof.peeking = true
  peekFor = 0
  if (roof.diaryOpen) roof.diaryOpen = false
  freeze('peek')
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: ventCam })
  sfx('can_scrape', VENT.cam, { volume: 0.5, pitch: 1.4 }) // the hatch creaks
  log('peeking down the vent')
}

function stopPeek() {
  if (!roof.peeking) return
  roof.peeking = false
  unfreeze('peek')
  const mc = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (mc && mc.virtualCameraEntity === ventCam) mc.virtualCameraEntity = undefined // never clear a camera someone else set
}

function stepPeek(dt: number) {
  if (!roof.peeking) return
  peekFor += dt
  const pressed =
    inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN) ||
    inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN) ||
    inputSystem.isTriggered(InputAction.IA_JUMP, PointerEventType.PET_DOWN)
  if ((peekFor > VENT.minSeconds && pressed) || peekFor > VENT.maxSeconds || intro.active || ending()) {
    stopPeek()
    return
  }
  if (ventLook) {
    const want = chefSpot() ?? VENT.idleLook
    const t = Transform.getMutable(ventLook)
    t.position = Vector3.lerp(t.position, want, 1 - Math.exp(-VENT.follow * dt))
  }
}

// ---- Diary ----
let diaryEntity: Entity | null = null
let diaryOpenedAt = -1

export function diaryTurn(by: number) {
  if (!roof.diaryOpen) return
  roof.page = (roof.page + by + DIARY.length) % DIARY.length
  if (diaryEntity) {
    const at = worldPos(diaryEntity)
    if (at) sfx('ticket_pin', at, { volume: 0.5, pitch: 1.3 })
  }
}
export function diaryClose() {
  roof.diaryOpen = false
}

function pressDiary() {
  if (roof.peeking) return
  if (!roof.diaryOpen) {
    roof.diaryOpen = true
    roof.page = Math.floor(Math.random() * DIARY.length)
    diaryOpenedAt = clock
    log(`diary opened at page ${roof.page + 1}`)
  } else diaryTurn(1)
}

function stepDiary(p: Vector3 | null) {
  if (!roof.diaryOpen) return
  const at = diaryEntity ? worldPos(diaryEntity) : null
  if (!p || !at || flat(p, at) > DIARY_CLOSE || Math.abs(p.y - at.y) > 6) {
    roof.diaryOpen = false
    return
  }
  if (clock - diaryOpenedAt > 0.2 && inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)) diaryTurn(-1)
}

// ---- Flag and the ROOF RAT plates ----
let iAmRat = false
const labelled = new Map<Entity, string>() // player entity -> the wallet we labelled it for

let flagRest: Quaternion | null = null

function pressFlag(flag: Entity) {
  const at = worldPos(flag)
  if (at) {
    burst('sparkle', Vector3.add(at, Vector3.create(0, 4.5, 0)), 1.5)
    // the flag waves: a quick wobble round its pole, back to where it stands (kept from before the first wobble)
    if (!flagRest) {
      const q = Transform.get(flag).rotation
      flagRest = Quaternion.create(q.x, q.y, q.z, q.w)
    }
    const r = flagRest
    Tween.createOrReplace(flag, {
      mode: Tween.Mode.Rotate({ start: Quaternion.multiply(r, Quaternion.fromEulerDegrees(0, 25, 0)), end: r }),
      duration: 900,
      easingFunction: EasingFunction.EF_EASEOUTELASTIC
    })
  }
  if (iAmRat) {
    roofHooks.toast('STILL A ROOF RAT', 'The roof remembers.')
    return
  }
  iAmRat = true
  room.send('roofrat', { ok: true })
  AvatarNametag.createOrReplace(engine.PlayerEntity, { label: RAT_LABEL, labelColor: RAT_COLORS.label, backgroundColor: RAT_COLORS.background })
  sfx('music_hit_jingle')
  roofHooks.toast('ROOF RAT!', 'You claimed the roof. Everyone can see your new title.')
  log('claimed the roof')
}

function stepRats() {
  let list = ''
  for (const [, r] of engine.getEntitiesWith(RoofRats)) list = r.wallets
  const rats = new Set(list.split(',').filter((w) => w))
  const seen = new Set<Entity>()
  for (const [e, id] of engine.getEntitiesWith(PlayerIdentityData)) {
    const who = id.address.toLowerCase()
    const isRat = rats.has(who) || (e === engine.PlayerEntity && iAmRat)
    if (!isRat) continue
    seen.add(e)
    if (labelled.get(e) === who && AvatarNametag.has(e)) continue
    AvatarNametag.createOrReplace(e, { label: RAT_LABEL, labelColor: RAT_COLORS.label, backgroundColor: RAT_COLORS.background })
    labelled.set(e, who)
  }
  // a player who left (or an entity id now held by someone else): take our plate off
  for (const [e] of labelled) {
    if (seen.has(e)) continue
    if (AvatarNametag.has(e)) AvatarNametag.deleteFrom(e)
    labelled.delete(e)
  }
}

// ---- Setup ----
let clock = 0

export function setupRoof() {
  buildFence()

  let tries = 0
  let ready = false
  let fan: Entity | null = null
  let fanGlow: Entity | null = null
  let diaryGlow: Entity | null = null
  let flame: Entity | null = null
  let ratEvery = 0

  engine.addSystem((dt) => {
    clock += dt
    // the composite's entities can arrive a frame or two after main(): wire them up once they're there
    if (!ready && tries < 600) {
      tries++
      fan = find('Roof Vent Fan')
      diaryEntity = find('Roof Diary')
      const flag = find('Roof Flag')
      if (fan && diaryEntity && flag) {
        ready = true
        fanGlow = find('Roof Vent Fan Glow')
        diaryGlow = find('Roof Diary Glow')
        flame = find('Roof Camp Flame')
        const condFan = find('Roof Condenser Fan') // the condenser's blades turn all the time (art/p4_roof.py roof_details)
        if (condFan) Tween.setRotateContinuous(condFan, Quaternion.fromEulerDegrees(0, 1, 0), CONDENSER_SPIN)
        pigeon = setupPigeon()
        pointerEventsSystem.onPointerDown(
          { entity: fan, opts: { button: InputAction.IA_PRIMARY, hoverText: 'Peek down the vent', maxDistance: VENT.reach } },
          () => startPeek()
        )
        pointerEventsSystem.onPointerDown(
          { entity: diaryEntity, opts: { button: InputAction.IA_PRIMARY, hoverText: 'Read the diary', maxDistance: DIARY_REACH } },
          () => pressDiary()
        )
        pointerEventsSystem.onPointerDown(
          { entity: flag, opts: { button: InputAction.IA_PRIMARY, hoverText: 'Claim the roof', maxDistance: FLAG_REACH } },
          () => pressFlag(flag)
        )
        log('roof wired up')
      }
    }

    const p = playerPos()
    stepPigeon(dt, p)
    stepPeek(dt)
    stepDiary(p)

    if (ready) {
      const up = !!p && onRoof(p)
      const fanAt = fan ? Transform.getOrNull(fan)?.position : null
      const diaryAt = diaryEntity ? worldPos(diaryEntity) : null
      setVisible(fanGlow, up && !roof.peeking && !!fanAt && !!p && flat(p, fanAt) < GLOW_NEAR)
      setVisible(diaryGlow, up && !roof.diaryOpen && !!diaryAt && !!p && flat(p, diaryAt) < GLOW_NEAR)
      if (flame) {
        const t = clock
        const s = 1 + 0.12 * Math.sin(t * 9.1) + 0.07 * Math.sin(t * 23.7)
        Transform.getMutable(flame).scale = Vector3.create(1 + 0.05 * Math.sin(t * 13.3), s, 1 + 0.05 * Math.cos(t * 11.9))
      }
    }

    ratEvery -= dt
    if (ratEvery <= 0) {
      ratEvery = 1
      stepRats()
    }
  })
}
