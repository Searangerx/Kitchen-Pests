// The dining doors' two leaves (2026-11-24, the victory storm-out). Split out of the "Dining Doors" group model by
// art/split_dining_doors.py so they can swing; each model's origin is on its hinge (the leaf's outer edge, at the
// floor). Client only and not synced: every client swings them from ChefState (mode 'exit': he shoulders them open;
// 'gone': they flap shut behind him). Someone arriving later just sees them shut.
import { engine, Entity, Transform, GltfContainer, Tween, TweenSequence, EasingFunction } from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { ChefState } from './shared'
import { sfx } from '../sfx'

const KIT = 'assets/Models/kitchen/'
// the group entity sits at (104, 0, 5); the hinges are 11.5 m either side of centre, 2.7 m toward the wall. glTF x comes
// out mirrored in the scene, so the "left" leaf (left in Blender) hangs on the right-hand hinge, reaching back toward
// the centre. open: the yaw sign that swings it outward, away from the kitchen (-Z). Both seen in-world 2026-11-24.
const LEAVES = [
  { model: 'g_dining_door_left', hinge: Vector3.create(115.5, 0, 2.3), open: -1 },
  { model: 'g_dining_door_right', hinge: Vector3.create(92.5, 0, 2.3), open: 1 }
]
const SWING = {
  hitAt: 0.7, // seconds into his ShoulderDoor clip when his shoulder meets the doors
  openDegrees: 80, // outward, away from the kitchen
  openSeconds: 0.25,
  // shutting behind him: past closed into the kitchen, back, and settle (a swing door flapping to a stop)
  flap: [-24, 12, -5, 0],
  flapSeconds: [0.45, 0.35, 0.3, 0.25]
}

const log = (msg: string) => console.log(`[CLIENT doors] ${msg}`)
const yawQ = (deg: number) => Quaternion.fromEulerDegrees(0, deg, 0)

export function setupDiningDoors() {
  // the dark inside (art/dining_doorway.py, like the walk-in's): just proud of the wall (z 2.0), inside the shut leaves
  // (z 2.0-2.65) so it only shows while they're open
  const doorway = engine.addEntity()
  Transform.create(doorway, { position: Vector3.create(104, 0, 2.03) })
  GltfContainer.create(doorway, { src: `${KIT}dining_doorway.gltf`, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })

  const leaves: { e: Entity; sign: number; at: number }[] = LEAVES.map((l) => {
    const e = engine.addEntity()
    Transform.create(e, { position: l.hinge })
    GltfContainer.create(e, { src: `${KIT}${l.model}.gltf`, visibleMeshesCollisionMask: 3, invisibleMeshesCollisionMask: 0 })
    return { e, sign: l.open, at: 0 }
  })

  const swingTo = (degrees: number[], seconds: number[], first: EasingFunction) => {
    for (const leaf of leaves) {
      const angles = degrees.map((d) => d * leaf.sign)
      Tween.createOrReplace(leaf.e, {
        mode: Tween.Mode.Rotate({ start: yawQ(leaf.at), end: yawQ(angles[0]) }),
        duration: seconds[0] * 1000,
        easingFunction: first
      })
      if (angles.length > 1) {
        TweenSequence.createOrReplace(leaf.e, {
          sequence: angles.slice(1).map((a, i) => ({
            mode: Tween.Mode.Rotate({ start: yawQ(angles[i]), end: yawQ(a) }),
            duration: seconds[i + 1] * 1000,
            easingFunction: EasingFunction.EF_EASESINE
          }))
        })
      } else if (TweenSequence.has(leaf.e)) TweenSequence.deleteFrom(leaf.e)
      leaf.at = angles[angles.length - 1]
    }
  }

  let lastMode = ''
  let openIn = -1 // seconds until the shoulder lands (-1: not waiting)
  engine.addSystem((dt) => {
    if (openIn >= 0) {
      openIn -= dt
      if (openIn < 0) {
        swingTo([SWING.openDegrees], [SWING.openSeconds], EasingFunction.EF_EASEOUTQUAD)
        sfx('door_bang', null) // heard full: the cinematic's camera isn't where you stand
        log('burst open')
      }
    }
    for (const [, st] of engine.getEntitiesWith(ChefState)) {
      if (st.mode === lastMode) return
      const live = lastMode !== ''
      lastMode = st.mode
      if (st.mode === 'exit' && live) openIn = SWING.hitAt
      else if (st.mode === 'gone' && live && leaves[0].at !== 0) {
        openIn = -1
        swingTo(SWING.flap, SWING.flapSeconds, EasingFunction.EF_EASEINQUAD)
        sfx('door_slam', null, { volume: 0.8 })
        log('flapping shut')
      } else if (st.mode !== 'exit' && st.mode !== 'gone' && leaves[0].at !== 0) {
        // anything else (a reset, arriving mid-swing): just shut
        openIn = -1
        for (const leaf of leaves) {
          Tween.deleteFrom(leaf.e)
          if (TweenSequence.has(leaf.e)) TweenSequence.deleteFrom(leaf.e)
          Transform.getMutable(leaf.e).rotation = yawQ(0)
          leaf.at = 0
        }
      }
    }
  })
}
