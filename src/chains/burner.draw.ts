// Hot Burner visuals (moved out of ../traps.ts): the salt shaker tipped over the soup, the knob, and
// the burner flame, which also shows for the flame mess (knob turned first). Glow and hover text are done by ../traps.ts.
// Pieces (found by name): "Salt Shaker", "Burner Knob", "Stockpot", "Burner Flame" (hidden in the scene, sitting on the
// ring; it replaced a code-made emissive cylinder, which is still made if the piece is missing). The
// particle flame and the light over it are ../fx.ts.
import { engine, Entity, Transform, VisibilityComponent, Tween, EasingFunction, Material, MeshRenderer } from '@dcl/sdk/ecs'
import { Vector3, Color3, Color4, Quaternion } from '@dcl/sdk/math'
import { burnerLook } from './burner'
import { ChainDraw, find, log, moveTurn, popVisible, cancelPath, TIDY_SECONDS } from './draw-kit'

// The salt lives on the range's overshelf (scene (62, 24.6, 92.2), above the Stockpot). Pushed, it topples
// forward and lies on the shelf with its cap over the edge, pouring into the pot (../fx.ts 'salt' from the cap).
const SALT_TIP_OFFSET = Vector3.create(0, 1.3, 1.1) // from its home: lying on its side, base against the riser
const SALT_TIP_ROTATION = Quaternion.fromEulerDegrees(-95, 0, 0) // cap toward the room, a little down
const SALT_TIP_SECONDS = 0.45
const KNOB_ON_ROTATION = Quaternion.fromEulerDegrees(0, 0, -100)
// The burner by the knob, measured from the knob (the range top is at y 15, front edge z 82.5). FLAME_AT in
// burner.ts (where he sees it) is this spot, and ../fx.ts keeps a copy of it for the particle flame.
// The owner moved the knob along the panel to (57.06, 12.13, 81.2); the hot ring stays (52.6, 15.15, 85.4).
const HOT_RING_OFFSET = Vector3.create(-4.4588, 3.0244, 4.2)
const HOT_RING_RADIUS = 2.6 // the fallback ring only
const FLAME_PIECE = 'Burner Flame'
const FLAME_POP_MS = 350 // the flame grows in when we see the knob turned live
const FLAME_POP_FROM = 0.15
const KNOB_OFF_SECONDS = 0.4 // the knob turning back off (he turns it off, or the reset)

let salt: Entity
let knob: Entity
let flame: Entity
let flameScale = Vector3.One()
let saltHome = Vector3.Zero()
let saltHomeRot = Quaternion.Identity()
let saltTipped = Vector3.Zero()
let knobOff = Quaternion.Identity()
let shown = { salted: false, on: false }

/** No "Burner Flame" piece: a glowing disc on the ring, as before. */
function makeRing(at: Vector3) {
  const ring = engine.addEntity()
  Transform.create(ring, { position: at, scale: Vector3.create(HOT_RING_RADIUS * 2, 0.08, HOT_RING_RADIUS * 2) })
  MeshRenderer.setCylinder(ring)
  Material.setPbrMaterial(ring, {
    albedoColor: Color4.create(1, 0.25, 0.05, 1),
    emissiveColor: Color3.create(1, 0.3, 0.05),
    emissiveIntensity: 4,
    castShadows: false
  })
  return ring
}

export const burnerDraw: ChainDraw = {
  setup() {
    const s = find('Salt Shaker')
    const k = find('Burner Knob')
    const pot = find('Stockpot')
    if (!s || !k || !pot) return false
    salt = s
    knob = k
    saltHome = Vector3.clone(Transform.get(salt).position)
    saltHomeRot = Transform.get(salt).rotation
    saltTipped = Vector3.add(saltHome, SALT_TIP_OFFSET)
    knobOff = Transform.get(knob).rotation
    flame = find(FLAME_PIECE) ?? makeRing(Vector3.add(Transform.get(knob).position, HOT_RING_OFFSET))
    flameScale = Vector3.clone(Transform.get(flame).scale)
    VisibilityComponent.createOrReplace(flame, { visible: false })
    return true
  },

  draw(v, live) {
    const was = shown
    shown = { salted: burnerLook.salted(v), on: burnerLook.on(v) }
    // salt shaker: on the overshelf, or toppled over its edge pouring into the soup (back home over TIDY_SECONDS when watched live)
    Tween.deleteFrom(salt)
    cancelPath(salt)
    if (!shown.salted && live && was.salted) {
      moveTurn(salt, saltTipped, saltHome, SALT_TIP_ROTATION, saltHomeRot, TIDY_SECONDS, true, EasingFunction.EF_EASEQUAD)
    } else if (shown.salted && live && !was.salted) {
      moveTurn(salt, saltHome, saltTipped, saltHomeRot, SALT_TIP_ROTATION, SALT_TIP_SECONDS, true, EasingFunction.EF_EASEINQUAD)
    } else {
      const t = Transform.getMutable(salt)
      t.position = shown.salted ? saltTipped : saltHome
      t.rotation = shown.salted ? SALT_TIP_ROTATION : saltHomeRot
    }
    // knob turned and the flame burning whenever the burner is on (the trap, or the flame mess)
    const lit = shown.on && live && !was.on
    const out = !shown.on && live && was.on // turned off (he did, or the reset): the flame shrinks away
    if (out) {
      Tween.createOrReplace(knob, {
        mode: Tween.Mode.Rotate({ start: KNOB_ON_ROTATION, end: knobOff }),
        duration: KNOB_OFF_SECONDS * 1000,
        easingFunction: EasingFunction.EF_EASEOUTQUAD
      })
      popVisible(flame, false, true, flameScale)
    } else if (lit) {
      cancelPath(flame)
      Tween.deleteFrom(flame)
      Tween.createOrReplace(knob, {
        mode: Tween.Mode.Rotate({ start: knobOff, end: KNOB_ON_ROTATION }),
        duration: 400,
        easingFunction: EasingFunction.EF_EASEOUTBACK
      })
      Tween.createOrReplace(flame, {
        mode: Tween.Mode.Scale({ start: Vector3.scale(flameScale, FLAME_POP_FROM), end: flameScale }),
        duration: FLAME_POP_MS,
        easingFunction: EasingFunction.EF_EASEOUTBACK
      })
      VisibilityComponent.createOrReplace(flame, { visible: true })
    } else if (!live || shown.on !== was.on) {
      Tween.deleteFrom(knob)
      Transform.getMutable(knob).rotation = shown.on ? KNOB_ON_ROTATION : knobOff
      cancelPath(flame)
      Tween.deleteFrom(flame)
      Transform.getMutable(flame).scale = flameScale
      VisibilityComponent.createOrReplace(flame, { visible: shown.on })
    }
    log(`burner: ${v.step}${v.mess ? ` (mess ${v.mess})` : ''}${live ? '' : ' (caught up)'}`)
  }
}
