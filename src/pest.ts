// The "pest": a fake tiny human the chef grabs and throws, used by the intro (./cinematic.ts) and
// for a caught player in gameplay (./chef/client.ts). It's a plain GLB, not an AvatarShape: the Explorer moves and
// animates an AvatarShape on its own (it lags behind its position and loops its own walk/run), so a carried one
// jittered and rubber-banded. This one goes exactly where the scene puts it and plays only these clips.
// Model and clips: art/pest/build_pest.py (the Referee, ~1.8 m here).
import { engine, Entity, Transform, GltfContainer, Animator, VisibilityComponent } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'

const MODEL = 'assets/Models/pest/pest.glb'
// 1.12 m in the file. 1.6 made him ~1.8 m, a player's height, which read too small from the intro's cameras, so he's
// half as big again (~2.7 m; still fits under the 3.2 m bucket).
const SCALE = 2.4
const CLIPS = ['Sneak', 'Scared', 'Dangle', 'Tumble', 'Land'] as const
export type PestClip = (typeof CLIPS)[number]
const LOOPING: PestClip[] = ['Sneak', 'Dangle', 'Tumble']
const SPIN_PIVOT = 0.9 // metres above his origin: he tumbles round his middle, not his feet
const SPIN_SPEED = 600 // degrees per second while tumbling

/**
 * root: move and turn this (origin at his feet; in Dangle, at his seat, so put it on the palm).
 * Its children spin him (Tumble) and hold the scaled model.
 */
export type Pest = { root: Entity; spin: Entity; model: Entity; clip: PestClip; spinning: boolean; angle: number }

const pests = new Set<Pest>()
let systemAdded = false

export function makePest(position: Vector3, yaw: number, clip: PestClip = 'Sneak'): Pest {
  if (!systemAdded) {
    systemAdded = true
    engine.addSystem((dt) => {
      for (const p of pests) {
        if (!p.spinning) continue
        p.angle = (p.angle + SPIN_SPEED * dt) % 360
        Transform.getMutable(p.spin).rotation = Quaternion.fromEulerDegrees(p.angle, 0, 0)
      }
    })
  }
  const root = engine.addEntity()
  Transform.create(root, { position, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  const spin = engine.addEntity()
  Transform.create(spin, { parent: root, position: Vector3.create(0, SPIN_PIVOT, 0) })
  const model = engine.addEntity()
  Transform.create(model, { parent: spin, position: Vector3.create(0, -SPIN_PIVOT, 0), scale: Vector3.create(SCALE, SCALE, SCALE) })
  GltfContainer.create(model, { src: MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  Animator.create(model, {
    states: CLIPS.map((c) => ({ clip: c, playing: c === clip, loop: LOOPING.includes(c), speed: 1, shouldReset: !LOOPING.includes(c) }))
  })
  const pest: Pest = { root, spin, model, clip, spinning: false, angle: 0 }
  pests.add(pest)
  return pest
}

/** Plays a clip; Tumble also spins him head over heels, anything else stands him back up. */
export function pestClip(p: Pest, clip: PestClip) {
  const spinning = clip === 'Tumble'
  if (spinning !== p.spinning) {
    p.spinning = spinning
    p.angle = 0
    Transform.getMutable(p.spin).rotation = Quaternion.Identity()
  }
  if (clip === p.clip) return
  p.clip = clip
  Animator.playSingleAnimation(p.model, clip, !LOOPING.includes(clip))
}

/** Ground one Sneak cycle covers at speed 1 (STRIDE in build_pest.py x 4 x SCALE), for feet that don't skate. */
export const SNEAK_STRIDE = 4 * 0.12 * SCALE

/** Sets the current clip's playback speed (1 = as authored). */
export function pestSpeed(p: Pest, speed: number) {
  const state = Animator.getClipOrNull(p.model, p.clip)
  if (state) state.speed = speed
}

export function pestVisible(p: Pest, visible: boolean) {
  VisibilityComponent.createOrReplace(p.model, { visible })
}

export function removePest(p: Pest) {
  pests.delete(p)
  engine.removeEntity(p.model)
  engine.removeEntity(p.spin)
  engine.removeEntity(p.root)
}
