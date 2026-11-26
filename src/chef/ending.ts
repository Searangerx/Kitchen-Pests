// The win, on each client. The server decides when (ChefState phase 'won', then modes 'storm', 'exit', 'gone':
// ./brain.ts FIGHT and STORM); this file only films it. Victory cinematic (2026-11-24 rework, owner: the old ending
// teleported everyone round the feast and then seemed to lock up; then "storms out through the double doors").
// Letterboxed (the line in the bars, his voice heard full: ../sfx.ts), players frozen where they stand:
//   1. the last hit:  a push-in on him wherever the trap got him, while the reaction plays out
//   2. storm:         cut to him stomping down the room toward the dining doors, ranting (put there behind the cut)
//   3. exit:          from the side as he shoulders the doors open and is through them (the leaves: ./doors.ts)
//   4. the feast:     the doors flap shut, "Enjoy your FEAST..." from behind them, the feast grows, confetti
// then the camera comes back, THE KITCHEN IS YOURS! goes up (../ui.tsx: not during the shots, it covered him)
// and everyone is free to walk the feast while the banner counts down to the lobby.
// Someone in their intro, or arriving mid-ending, just sees the feast.
import {
  engine,
  Entity,
  inputSystem,
  InputAction,
  PointerEventType,
  Transform,
  GltfContainer,
  ParticleSystem,
  Tween,
  EasingFunction,
  VirtualCamera,
  MainCamera
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color4 } from '@dcl/sdk/math'
import { ChefState, ChefPose, FEAST_CENTRE, FIGHT, DEV_TOOLS, room } from './shared'
import { CHEF_VOICE } from './voice-lines'
import { intro } from '../intro'
import { freeze, unfreeze } from '../freeze'

// ---- Tunables ----
const KIT = 'assets/Models/kitchen/'
// The feast: a plate stack in the middle with food round it (offsets in metres from FEAST_CENTRE).
const FEAST: { model: string; at: [number, number, number]; turn: number }[] = [
  { model: 'plate_stack', at: [0, 0, 0], turn: 0 },
  { model: 'dish_meatball', at: [0, 1.8, 0], turn: 20 },
  { model: 'bread_crust', at: [4.5, 0, 1], turn: 40 },
  { model: 'tomato', at: [-4, 0, 2.2], turn: 0 },
  { model: 'potato', at: [1.5, 0, 4.6], turn: 70 },
  { model: 'lettuce_leaf', at: [-2, 0, -4.4], turn: 15 },
  { model: 'lemon', at: [3.6, 0, -3.2], turn: 110 },
  { model: 'tray_buns', at: [-5.2, 0, -1.6], turn: 80 },
  { model: 'crumb_trail', at: [2, 0.05, -6.5], turn: 30 }
]
// The victory cinematic's shots (positions in scene metres; he's ~28 m tall, chest ~17 m)
const WIN = {
  blendIn: 0.8, // player camera -> the first shot
  blendOut: 1.5, // the last shot -> back to the player
  // 1. the last hit: from toward the room's centre, pushing in on him
  hit: { roomCentre: Vector3.create(64, 0, 48), from: 36, to: 26, height: 18, lookHeight: 15, pushSeconds: 4 },
  // 2. storm: low by the doors, looking back up the room as he stomps toward us (he walks STORM.from -> STORM.door);
  //    the camera backs off to the side as he comes, so he passes it rather than walking into the lens
  storm: { from: Vector3.create(90, 9, 12), to: Vector3.create(80, 12, 18), lookAt: Vector3.create(104, 16, 32), seconds: 6 },
  // 3. exit: from the side, the doors and him in frame
  exit: { from: Vector3.create(76, 14, 30), to: Vector3.create(79, 15, 27), lookAt: Vector3.create(104, 14, 8), seconds: 5 },
  // 4. the feast: from the room, over the feast at the shut doors, dollying in
  feast: { from: Vector3.create(102, 18, 60), to: Vector3.create(102, 15, 52), lookAt: Vector3.create(103, 8, 18), seconds: 7 },
  maxSeconds: 30 // let go whatever happens (a lost state update, a stuck server)
}
/** What ../ui.tsx draws over the cinematic: letterbox bars and the chef's line. */
export const victory = { letterbox: false, caption: '' }
const CONFETTI_SECONDS = 4
// Confetti: cones spray along the emitter ENTITY's +Z (initialRotation only turns each particle), so the
// entity is tipped -90 on X to spray up, and the cone angle sends it out. maxParticles is part of the scene budget
// in ../fx.ts: 4 composite emitters (200) + fx pool (3 x 130) + this (350) = 8 emitters, 940 particles of 1,000.
const CONFETTI = {
  height: 3, // emitter above the feast
  maxParticles: 350,
  rate: 90, // x lifetime 3.5 = 315 live at most
  lifetime: 3.5,
  angle: 40, // cone half-angle: up and out
  speed: { start: 12, end: 20 }
}
// The feast props grow in one after another instead of popping (skipped for someone arriving mid-feast).
const FEAST_GROW = { seconds: 0.6, stagger: 0.12 }
// ...and shrink away when the kitchen resets, instead of vanishing (polish pass, unseen in-world)
const FEAST_SHRINK = { seconds: 0.4, stagger: 0.06 }
// The loss: a shot of the gloating chef, from the middle of the room so it never ends up in a wall.
const LOSE_SHOT = {
  roomCentre: Vector3.create(64, 0, 48),
  distance: 34, // metres from him, toward the room's centre
  height: 20,
  lookHeight: 17, // his chest
  holdSeconds: FIGHT.lostSeconds - 3, // released a little before the reset to the lobby
  transitionSeconds: 1
}

const log = (msg: string) => console.log(`[CLIENT ending] ${msg}`)


// ---- Small timer helper ----
const timers: { t: number; done: () => void }[] = []
const wait = (seconds: number) => new Promise<void>((resolve) => timers.push({ t: seconds, done: resolve }))

export function setupEnding() {
  engine.addSystem((dt) => {
    for (let i = timers.length - 1; i >= 0; i--) {
      timers[i].t -= dt
      if (timers[i].t <= 0) {
        const done = timers[i].done
        timers.splice(i, 1)
        done()
      }
    }
  })

  const centre = Vector3.create(FEAST_CENTRE.x, 0.2, FEAST_CENTRE.z)
  let feast: Entity[] = []
  let confetti: Entity | null = null

  const layFeast = (animate: boolean) => {
    if (feast.length) return
    feast = FEAST.map((item, i) => {
      const e = engine.addEntity()
      Transform.create(e, {
        position: Vector3.add(centre, Vector3.create(...item.at)),
        rotation: Quaternion.fromEulerDegrees(0, item.turn, 0),
        scale: animate ? Vector3.create(0.001, 0.001, 0.001) : Vector3.One()
      })
      if (animate) {
        wait(i * FEAST_GROW.stagger).then(() => {
          if (!feast.includes(e)) return // cleared meanwhile
          Tween.createOrReplace(e, {
            mode: Tween.Mode.Scale({ start: Vector3.create(0.001, 0.001, 0.001), end: Vector3.One() }),
            duration: FEAST_GROW.seconds * 1000,
            easingFunction: EasingFunction.EF_EASEOUTBACK
          })
        }).catch((err) => log(`feast grow failed: ${err}`))
      }
      // no colliders, so nobody gets stuck in the food when they're gathered round
      GltfContainer.create(e, { src: `${KIT}${item.model}.gltf`, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
      return e
    })
    log('feast laid out')
  }

  const clearFeast = () => {
    const going = feast
    going.forEach((e, i) => {
      wait(i * FEAST_SHRINK.stagger)
        .then(() => {
          Tween.createOrReplace(e, {
            mode: Tween.Mode.Scale({ start: Vector3.One(), end: Vector3.create(0.001, 0.001, 0.001) }),
            duration: FEAST_SHRINK.seconds * 1000,
            easingFunction: EasingFunction.EF_EASEINBACK
          })
          return wait(FEAST_SHRINK.seconds)
        })
        .then(() => engine.removeEntity(e))
        .catch((err) => log(`feast clear failed: ${err}`))
    })
    feast = []
    if (confetti) engine.removeEntity(confetti)
    confetti = null
  }

  const throwConfetti = async () => {
    confetti = engine.addEntity()
    Transform.create(confetti, {
      position: Vector3.add(centre, Vector3.create(0, CONFETTI.height, 0)),
      rotation: Quaternion.fromEulerDegrees(-90, 0, 0) // the cone's +Z points up
    })
    ParticleSystem.create(confetti, {
      active: true,
      rate: CONFETTI.rate,
      maxParticles: CONFETTI.maxParticles,
      lifetime: CONFETTI.lifetime,
      gravity: 0.6,
      initialSize: { start: 0.35, end: 0.6 },
      initialColor: { start: Color4.create(1, 0.85, 0.2, 1), end: Color4.create(0.3, 0.8, 1, 1) },
      colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) }, // fade out
      initialVelocitySpeed: CONFETTI.speed,
      shape: ParticleSystem.Shape.Cone({ angle: CONFETTI.angle, radius: 2 })
    })
    await wait(CONFETTI_SECONDS)
    const ps = confetti ? ParticleSystem.getMutableOrNull(confetti) : null
    if (ps) ps.active = false
  }

  // ---- The victory cinematic: one virtual camera, cut or dollied between shots ----
  let winCam: Entity | null = null
  let winLook: Entity | null = null
  let winStage: '' | 'hit' | 'storm' | 'exit' | 'feast' | 'out' = ''
  let winTime = 0
  let stageTime = 0
  let stageSeconds = 0

  /** Cut the camera to `from` (looking at `look`), dollying to `to` over `seconds`. */
  const shoot = (from: Vector3, to: Vector3, look: Vector3, seconds: number) => {
    if (!winCam || !winLook) {
      winCam = engine.addEntity()
      winLook = engine.addEntity()
      Transform.create(winLook, { position: look })
      Transform.create(winCam, { position: from })
      VirtualCamera.create(winCam, {
        lookAtEntity: winLook,
        fov: 55,
        defaultTransition: { transitionMode: VirtualCamera.Transition.Time(WIN.blendIn) }
      })
      MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: winCam })
    } else {
      Transform.getMutable(winLook).position = look
      Tween.deleteFrom(winCam)
      Transform.getMutable(winCam).position = from
    }
    Tween.createOrReplace(winCam, {
      mode: Tween.Mode.Move({ start: from, end: to }),
      duration: seconds * 1000,
      easingFunction: EasingFunction.EF_EASEOUTSINE
    })
  }

  const caption = (says: string) => {
    victory.caption = CHEF_VOICE[says]?.text ?? says
  }

  const startWin = (says: string) => {
    let at = WIN.hit.roomCentre
    for (const [, pose] of engine.getEntitiesWith(ChefPose)) at = Vector3.create(pose.x, 0, pose.z)
    const away = Vector3.subtract(WIN.hit.roomCentre, at)
    const len = Math.max(1, Vector3.length(away))
    const dir = Vector3.create(away.x / len, 0, away.z / len)
    const H = WIN.hit
    const camAt = (d: number) => Vector3.create(at.x + dir.x * d, H.height, at.z + dir.z * d)
    freeze('ending')
    victory.letterbox = true
    caption(says)
    winStage = 'hit'
    winTime = 0
    stageTime = 0
    stageSeconds = H.pushSeconds
    shoot(camAt(H.from), camAt(H.to), Vector3.create(at.x, H.lookHeight, at.z), H.pushSeconds)
    log('victory: the last hit')
  }

  const shot = (stage: 'storm' | 'exit', says: string) => {
    const S = WIN[stage]
    caption(says)
    winStage = stage
    stageTime = 0
    shoot(S.from, S.to, S.lookAt, S.seconds)
    log(`victory: ${stage}`)
  }

  const feastShot = (says: string) => {
    const F = WIN.feast
    caption(says)
    winStage = 'feast'
    stageTime = 0
    stageSeconds = F.seconds
    shoot(F.from, F.to, F.lookAt, F.seconds)
    log('victory: the feast')
  }

  /** Hand the camera back and let go of the player (also the failsafe: safe to call any time). */
  const endWin = (why: string) => {
    if (!winStage || winStage === 'out') return
    victory.letterbox = false
    victory.caption = ''
    winStage = 'out'
    stageTime = 0
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
    unfreeze('ending')
    log(`victory: camera back (${why})`)
  }

  engine.addSystem((dt) => {
    if (!winStage) return
    winTime += dt
    stageTime += dt
    if (winStage === 'out') {
      // the blend back is done: drop the camera entities
      if (stageTime < WIN.blendOut) return
      if (winCam) engine.removeEntity(winCam)
      if (winLook) engine.removeEntity(winLook)
      winCam = null
      winLook = null
      winStage = ''
      return
    }
    if (winStage === 'feast' && stageTime >= stageSeconds) endWin('the feast shot is over')
    else if (winTime >= WIN.maxSeconds) endWin('failsafe')
  })

  // The loss: frozen, watching him gloat, while the HUD says THE CHEF WINS
  const loseShot = async () => {
    let at = LOSE_SHOT.roomCentre
    for (const [, pose] of engine.getEntitiesWith(ChefPose)) at = Vector3.create(pose.x, 0, pose.z)
    const away = Vector3.subtract(LOSE_SHOT.roomCentre, at)
    const len = Math.max(1, Vector3.length(away))
    const camPos = Vector3.create(
      at.x + (away.x / len) * LOSE_SHOT.distance,
      LOSE_SHOT.height,
      at.z + (away.z / len) * LOSE_SHOT.distance
    )
    freeze('ending')
    const cam = engine.addEntity()
    const look = engine.addEntity()
    try {
      Transform.create(look, { position: Vector3.create(at.x, LOSE_SHOT.lookHeight, at.z) })
      Transform.create(cam, { position: camPos })
      VirtualCamera.create(cam, {
        lookAtEntity: look,
        fov: 55,
        defaultTransition: { transitionMode: VirtualCamera.Transition.Time(LOSE_SHOT.transitionSeconds) }
      })
      MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam })
      log('lose shot')
      await wait(LOSE_SHOT.holdSeconds)
      MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
      await wait(LOSE_SHOT.transitionSeconds)
    } finally {
      engine.removeEntity(cam)
      engine.removeEntity(look)
      unfreeze('ending')
    }
  }

  let lastPhase = ''
  engine.addSystem(() => {
    for (const [, st] of engine.getEntitiesWith(ChefState)) {
      if (st.phase === lastPhase) return
      const live = lastPhase !== ''
      lastPhase = st.phase
      if (st.phase === 'lost' && live && !intro.active) loseShot().catch((e) => log(`lose shot failed: ${e}`))
    }
  })

  // The win, from the state: phase 'won' starts the cinematic, 'storm', 'exit' and 'gone' cut to the next shots
  let lastMode = ''
  let lastWinPhase = ''
  let first = true
  engine.addSystem(() => {
    for (const [, st] of engine.getEntitiesWith(ChefState)) {
      const live = !first
      first = false
      const phaseChanged = st.phase !== lastWinPhase
      const modeChanged = st.mode !== lastMode
      lastWinPhase = st.phase
      lastMode = st.mode
      if (st.phase !== 'won') {
        if (winStage && winStage !== 'out') endWin('the fight is over')
        if (feast.length) {
          clearFeast()
          log('feast cleared: new fight')
        }
        return
      }
      // a win I watched start (not mid-intro, not arriving into it) gets the cinematic
      if (phaseChanged && live && !intro.active) startWin(st.says)
      if (!modeChanged) return
      const filming = winStage && winStage !== 'out'
      if ((st.mode === 'storm' || st.mode === 'exit') && filming) shot(st.mode, st.says)
      if (st.mode === 'gone') {
        layFeast(live)
        if (live) throwConfetti().catch((e) => log(`confetti failed: ${e}`))
        if (filming) feastShot(st.says)
      }
    }
  })

  // Dev only (shared.ts DEV_TOOLS): key 4 skips to the win
  if (DEV_TOOLS) {
    engine.addSystem(() => {
      if (inputSystem.isTriggered(InputAction.IA_ACTION_6, PointerEventType.PET_DOWN)) {
        log('dev: asking for the win')
        room.send('dev', { what: 'win' }).catch((e) => log(`dev win failed: ${e}`))
      }
    })
  }
}
