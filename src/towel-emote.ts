// Towel climb animation. Client only. Plays the custom clips built in art/emotes/climb/build_climb.py on
// the local player, driven by towelClimb() from ./towels.ts:
//   climbing                     -> towel_climb_emote.glb (diagonal-pair wall climb, 0.6 s loop)
//   hanging / descending         -> towel_hang_emote.glb  (hands up, feet on the towel, a slow breath, 2 s loop)
//   mantling                     -> keeps the climb clip (it reads as pulling up)
//   none                         -> stopEmote
// UPPER BODY ONLY. Tried full body (v2 clips) and the owner reported "the full body animation doesn't run
// at all": the Explorer won't START a full-body emote while the avatar is airborne or moving (CharacterEmoteSystem.cs
// ConsumeEmoteIntent parks it until grounded), and a climber is held in the air by forces. Masked emotes have no such
// gate, so the arms play the clip and the legs show the Explorer's own airborne pose. A masked emote is suspended
// while the glider is open (SceneMaskedEmoteSystem.cs) and resumes once it closes.
// Re-triggering swaps the clip in place (no stop in between, which would flicker to locomotion).
import { engine, AvatarMask } from '@dcl/sdk/ecs'
import { triggerSceneEmote, stopEmote } from '~system/RestrictedActions'
import { towelClimb } from './towels'

const FULL_BODY = false
const CLIPS = {
  climb: 'assets/animations/towel_climb_emote.glb',
  hang: 'assets/animations/towel_hang_emote.glb'
}
const MIN_HOLD = 0.25 // s: a clip plays at least this long before swapping (W taps flip climbing <-> hanging)

type Clip = keyof typeof CLIPS | null
const clipFor = (s: ReturnType<typeof towelClimb>): Clip =>
  s === 'climbing' || s === 'mantling' ? 'climb' : s === 'hanging' || s === 'descending' ? 'hang' : null

const log = (msg: string) => console.log(`[towel-emote] ${msg}`)

export function setupTowelEmote() {
  let playing: Clip = null
  let since = 0
  engine.addSystem((dt) => {
    since += dt
    const want = clipFor(towelClimb())
    if (want === playing) return
    if (want && playing && since < MIN_HOLD) return // debounce a swap between the two loops (a stop is never delayed)
    playing = want
    since = 0
    if (want) {
      // (the cast: two @dcl/ecs copies are installed, so the identical AvatarMask enums don't match as types)
      const mask = (FULL_BODY ? undefined : AvatarMask.AM_UPPER_BODY) as unknown as Parameters<typeof triggerSceneEmote>[0]['mask']
      triggerSceneEmote({ src: CLIPS[want], loop: true, mask }).catch((e) => log(`play ${want} failed: ${e}`))
    } else if (typeof stopEmote === 'function') {
      // (older mobile apps have no stopEmote: the loop then ends with the player's next movement)
      stopEmote({}).catch((e) => log(`stop failed: ${e}`))
    }
  })
}
