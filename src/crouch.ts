// Crouching. Client only.
//   PC:     hold Ctrl (the Explorer's walk key, IA_WALK). Key 1 also toggles it, like the mobile button.
//   Mobile: a toggle button (IA_ACTION_3) with a crouching icon that turns orange while you're down.
// Animation (art/emotes/crouch/build_crouch.py):
//   still   -> crouch_idle_emote.glb, FULL BODY: hips low, knees bent, a breath and a glance (2 s loop)
//   moving  -> crouch_walk_upper_emote.glb, UPPER BODY over the Explorer's own walk: a Skyrim-like sneak (chest
//              forward, head level, arms loose and forward), 0.8 s loop
// The Explorer walks you while crouched (steering, facing, legs); AvatarLocomotionSettings caps walk/jog/run at
// CROUCH_SPEED. Moving cancels the full-body idle by design; the upper-body clip takes over the same frame.
// A full-body sneak walk blocks movement because the Explorer
// disables the player's CharacterController while a full-body emote plays (unity-explorer CharacterEmoteSystem,
// `characterController.enabled = !emoteComponent.IsPlayingEmote`), so the legs can only crouch while you stand still.
// The chef sees less of you: his cover ray aims at your head, which comes down by crouchHeadDrop() (./chef/client.ts).
// Crouch is suspended (and the toggle cleared) while anything else holds the player: the intro, a burrow hop, the
// bucket, the ending, or a towel (./freeze.ts, ./towels.ts): you stand up (on a towel the climb clip takes over).
import {
  engine,
  Transform,
  InputAction,
  inputSystem,
  PointerEventType,
  AvatarLocomotionSettings,
  TouchScreenControls,
  AvatarMask
} from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { triggerSceneEmote, stopEmote } from '~system/RestrictedActions'
import { frozenBy } from './freeze'
import { towelClimb } from './towels'

const CROUCH_SPEED = 1.8 // m/s while crouched (Explorer defaults: walk 1.5, jog 8, run 10)
const HOLD_KEY = InputAction.IA_WALK // Ctrl
const TOGGLE = InputAction.IA_ACTION_3 // mobile button; key 1 on PC
const MOVING = 0.4 // m/s: faster than this (or any WASD held) counts as moving
const SETTLE = 0.15 // s still before the full-body crouch comes back
const HEAD_DROP = { still: 0.55, walk: 0.2 } // m the head comes down (measured on the clips; walking keeps the hips up)
const CLIPS = {
  idle: 'assets/animations/crouch_idle_emote.glb',
  walk: 'assets/animations/crouch_walk_upper_emote.glb'
}
const ICONS = { off: 'assets/images/crouch_icon.png', on: 'assets/images/crouch_icon_on.png' }

type Clip = keyof typeof CLIPS | null
let playing: Clip = null
/** How far the local player's head is down from crouching, in metres (0 standing). */
export const crouchHeadDrop = () => (playing === 'idle' ? HEAD_DROP.still : playing === 'walk' ? HEAD_DROP.walk : 0)
export const isCrouching = () => playing !== null

const log = (msg: string) => console.log(`[crouch] ${msg}`)
// (the cast: two @dcl/ecs copies are installed, so the identical AvatarMask enums don't match as types; see ./towel-emote.ts)
type Mask = Parameters<typeof triggerSceneEmote>[0]['mask']
const UPPER = AvatarMask.AM_UPPER_BODY as unknown as Mask

const GAMEPAD = [
  InputAction.IA_POINTER, InputAction.IA_PRIMARY, InputAction.IA_SECONDARY, InputAction.IA_JUMP,
  InputAction.IA_ACTION_3, InputAction.IA_ACTION_4, InputAction.IA_ACTION_5, InputAction.IA_ACTION_6
]
const SHOWN_BY_DEFAULT = [InputAction.IA_JUMP, InputAction.IA_POINTER, InputAction.IA_PRIMARY]

/** Show the crouch toggle on mobile with the icon for `on`, keeping every other button and setting as it is. */
function setButton(on: boolean) {
  const cur = TouchScreenControls.getOrNull(engine.RootEntity)
  const others = cur
    ? cur.touchInputs.filter((t) => t.inputAction !== TOGGLE).map((t) => ({ ...t }))
    : GAMEPAD.filter((a) => a !== TOGGLE).map((a) => ({ inputAction: a, hide: !SHOWN_BY_DEFAULT.includes(a) }))
  const icon = { tex: { $case: 'texture' as const, texture: { src: on ? ICONS.on : ICONS.off } } }
  TouchScreenControls.createOrReplace(engine.RootEntity, {
    hideJoystick: cur?.hideJoystick ?? false,
    hideCrosshair: cur?.hideCrosshair ?? false,
    mainAction: cur?.mainAction,
    touchInputs: [...(others as any[]), { inputAction: TOGGLE, hide: false, icon }]
  })
}

function setSlow(slow: boolean) {
  if (slow) {
    AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, {
      walkSpeed: CROUCH_SPEED,
      jogSpeed: CROUCH_SPEED,
      runSpeed: CROUCH_SPEED
    })
  } else if (AvatarLocomotionSettings.has(engine.PlayerEntity)) {
    AvatarLocomotionSettings.deleteFrom(engine.PlayerEntity)
  }
}

function play(want: Clip) {
  if (want === playing) return
  const was = playing
  playing = want
  if (want) {
    // re-triggering swaps the clip in place (no stop in between, which would flash the standing pose)
    triggerSceneEmote({ src: CLIPS[want], loop: true, mask: want === 'walk' ? UPPER : undefined }).catch((e) =>
      log(`play ${want} failed: ${e}`)
    )
  } else if (was && typeof stopEmote === 'function') {
    // (older mobile apps have no stopEmote: the loop then ends with the player's next movement)
    stopEmote({}).catch((e) => log(`stop failed: ${e}`))
  }
}

export function setupCrouch() {
  let toggled = false
  let buttonOn: boolean | null = null
  let still = 0
  let last: Vector3 | null = null

  engine.addSystem((dt) => {
    const t = Transform.getOrNull(engine.PlayerEntity)
    if (!t) return
    const p = t.position
    const speed = last && dt > 0 ? Math.hypot(p.x - last.x, p.z - last.z) / dt : 0
    last = Vector3.clone(p)

    if (inputSystem.isTriggered(TOGGLE, PointerEventType.PET_DOWN)) toggled = !toggled
    const busy = frozenBy() || towelClimb() !== 'none'
    if (busy) toggled = false
    const want = !busy && (toggled || inputSystem.isPressed(HOLD_KEY))

    if (buttonOn !== want) {
      buttonOn = want
      setButton(want)
    }

    if (!want) {
      if (playing) {
        setSlow(false)
        // on a towel the climb clip has already replaced ours (./towel-emote.ts): a stop now would cut it off
        if (towelClimb() !== 'none') playing = null
        else play(null)
      }
      still = 0
      return
    }

    if (!playing) setSlow(true)
    const keys =
      inputSystem.isPressed(InputAction.IA_FORWARD) || inputSystem.isPressed(InputAction.IA_BACKWARD) ||
      inputSystem.isPressed(InputAction.IA_LEFT) || inputSystem.isPressed(InputAction.IA_RIGHT) ||
      inputSystem.isPressed(InputAction.IA_JUMP)
    // teleports (a hole, a reset) read as one huge speed: ignore anything faster than a launch
    const moving = keys || (speed > MOVING && speed < 60)
    still = moving ? 0 : still + dt
    play(moving ? 'walk' : still >= SETTLE || !playing ? 'idle' : playing)
  })
}
