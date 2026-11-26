// One owner for the local player's input freeze (review of towels.ts). Several systems freeze the player
// (the intro, burrow hops and pipe runs, a catch under the bucket, the ending's shots, the towel pull-over) and each used
// to write and delete the single InputModifier on engine.PlayerEntity itself, so one could unfreeze the player in the
// middle of another's freeze (a pull-over ending under the bucket let the caught player walk). Each now holds a named
// reason; the player stays frozen while any reason is held. Client only.
import { engine, InputModifier } from '@dcl/sdk/ecs'

// 'climb': walking is off while you hold a towel (W would walk you into it, A/D and S off it); ./towels.ts reads the
// keys itself (global input still reports while frozen) and moves you with forces. Walk-only: see WALK_ONLY below.
// 'peek': looking down the roof's vent fan (./roof.ts).
export type FreezeReason = 'intro' | 'burrow' | 'caught' | 'ending' | 'mantle' | 'climb' | 'peek'

const held = new Set<FreezeReason>()

// Reasons that stop walking only, not the glider (owner: grabbing a towel while gliding "gets really
// glitchy"). Explorer source (ApplyGliding.cs, UpdateInputJumpSystem.cs): an open glider closes only when the jump
// button is seen released (or on landing), and disableAll / disableGliding stop the jump button being read at all, so a
// full freeze taken mid-glide left the glider open for the whole climb. These reasons leave jump input live, so the
// glider closes as soon as you let go of jump. (disableJump only blocks a jump from the ground, not the glide input.)
const WALK_ONLY = new Set<FreezeReason>(['climb'])
let mode: 'none' | 'walk' | 'all' = 'none'

function apply() {
  const reasons = [...held]
  const want: typeof mode =
    reasons.length === 0 ? 'none' : reasons.every((r) => WALK_ONLY.has(r)) ? 'walk' : 'all'
  if (want === mode && (want === 'none') === !InputModifier.has(engine.PlayerEntity)) return
  mode = want
  if (want === 'none') {
    if (InputModifier.has(engine.PlayerEntity)) InputModifier.deleteFrom(engine.PlayerEntity)
    return
  }
  InputModifier.createOrReplace(engine.PlayerEntity, {
    mode: InputModifier.Mode.Standard(
      want === 'all'
        ? { disableAll: true, disableGliding: true }
        : { disableWalk: true, disableJog: true, disableRun: true, disableJump: true }
    )
  })
}

/** Freeze the player's input (movement, jump, glider) for this reason. Holding a reason twice is harmless. */
export function freeze(reason: FreezeReason) {
  held.add(reason)
  apply()
}

/** Drop this reason; the player moves again once no reason is held. */
export function unfreeze(reason: FreezeReason) {
  held.delete(reason)
  apply()
}

/** True while any reason other than the ones in `except` holds the player. */
export function frozenBy(...except: FreezeReason[]) {
  for (const r of held) if (!except.includes(r)) return true
  return false
}
