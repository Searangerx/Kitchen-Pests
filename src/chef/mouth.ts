// Lip sync, take 2 (take 1 with one-pose mouth clips layered over the body did not blend in-world).
// The chef model has a "<clip>_Talk" twin of every clip: the same body with his mouth wide open
// (art/chef/mouth_shapes.py says why this is the only kind of blend the Explorer can do). Each body clip plays
// together with its twin, and the twin's weight is how open his mouth is: 0 = his resting grin, 1 = wide open.
//
// ../sfx.ts calls startSpeech() when it plays a voiced line (./voice-lines.ts holds each line's Rhubarb mouth shapes);
// every frame the chef's Animator (./client.ts, and the intro's stand-in in ../cinematic.ts) calls showMouth(), which
// eases the twin's weight toward the opening of the shape due now.
//
// Rules for anything that touches his Animator: switch body clips with playBody() (not playSingleAnimation, which
// would stop the twin), and change a clip's speed with setBodySpeed() (the twin must keep the same speed and time).
import { engine, Entity, Animator, PBAnimationState } from '@dcl/sdk/ecs'
import type { VoiceLine } from './voice-lines'

export const TALK = '_Talk'
// How open each Rhubarb shape is (0..1 of the twin's wide-open mouth). Jaw only: the twins can't round or purse lips.
const OPEN: Record<string, number> = { X: 0, A: 0, B: 0.18, C: 0.5, D: 1, E: 0.6, F: 0.3, G: 0.08, H: 0.5 }
const LEAD = 0.03 // seconds: show each shape a touch before its sound (reads better than late)
const EASE = 22 // per second: how fast the jaw follows (higher = snappier)
const STEP = 0.05 // only resend the Animator when the opening moved this much (or reached shut / its target)

/** Twin states to add to a chef Animator next to `clips` (same loop settings, weight 0); `playing` = the clip the
 *  Animator starts on, whose twin must start with it. */
export function talkStates(clips: string[], looping: string[], playing: string): PBAnimationState[] {
  return clips.map((clip) => ({
    clip: clip + TALK,
    playing: clip === playing,
    loop: looping.includes(clip),
    speed: 1,
    shouldReset: !looping.includes(clip),
    weight: 0
  }))
}

// Resets (found when the intro chef glitched): the local preview's legacy player handles EVERY Animator
// update by stopping, rewinding and restarting each playing state whose shouldReset is true (unity-explorer
// LegacyAnimationPlayerSystem). The mouth updates the Animator many times a second, so a one-shot clip started with
// shouldReset (Notice, GrabFloor, Throw...) kept restarting. So: after a start, the mouth waits SETTLE seconds (the one
// reset reaches the renderer), then its next update clears shouldReset on the playing states. Unity's Play() also puts
// a newly started twin at weight 1, so the first update after a start always re-sends the weights.
//
// Weights (found in-world): the preview (and the asset-bundle converter) gives the model a legacy Animation
// component, and there a twin weighted `open` over a body clip left at weight 1 never showed: his mouth stayed shut even
// at open = 1. So the pair always shares one unit of weight: body 1 - open, twin open. That blends right whichever of
// the two Unity ranks higher, and was checked on screen (the mouth opens and shuts with it).
const SETTLE = 0.2 // seconds
let clock = 0
const startedAt = new Map<Entity, number>()
const resync = new Set<Entity>()

/** Like Animator.playSingleAnimation, but plays the clip's talking twin with it. */
export function playBody(model: Entity, clip: string, shouldReset: boolean) {
  const a = Animator.getMutableOrNull(model)
  if (!a) return
  const twin = clip + TALK
  for (const s of a.states) {
    const on = s.clip === clip || s.clip === twin
    s.playing = on
    s.shouldReset = on ? shouldReset : true
    if (on) s.weight = s.clip === twin ? open : 1 - open
  }
  startedAt.set(model, clock)
  resync.add(model)
}

/** A clip's playback speed, kept the same on its twin. */
export function setBodySpeed(model: Entity, clip: string, speed: number) {
  const a = Animator.getMutableOrNull(model)
  if (!a) return
  for (const s of a.states) if (s.clip === clip || s.clip === clip + TALK) s.speed = speed
}

// ---- What he's saying now ----
type Cue = { at: number; shape: string }
const parsed = new Map<string, Cue[]>()
function cuesOf(line: VoiceLine): Cue[] {
  let cues = parsed.get(line.mouth)
  if (!cues) {
    cues = line.mouth
      .split(' ')
      .filter((c) => c)
      .map((c) => ({ shape: c[0], at: Number(c.slice(1)) / 100 }))
    parsed.set(line.mouth, cues)
  }
  return cues
}
const speech = { cues: [] as Cue[], t: 0, end: 0 }
let open = 0 // eased opening, 0..1
engine.addSystem((dt) => {
  clock += dt
  speech.t += dt
  const target = targetOpen()
  open += (target - open) * Math.min(1, dt * EASE)
  if (Math.abs(target - open) < 0.01) open = target
})

function targetOpen(): number {
  const t = speech.t + LEAD
  if (!speech.cues.length || t >= speech.end) return 0
  let shape = 'X'
  for (const c of speech.cues) {
    if (c.at > t) break
    shape = c.shape
  }
  return OPEN[shape] ?? 0
}

/** A voiced line has just started playing. */
export function startSpeech(line: VoiceLine) {
  speech.cues = cuesOf(line)
  speech.t = 0
  speech.end = line.seconds
}

/** The voice was cut off. */
export function stopSpeech() {
  speech.cues = []
}

/** Set this model's talking twins to the current mouth opening (only touches the Animator when it really moved). */
const shown = new Map<Entity, number>()
export function showMouth(model: Entity) {
  if (clock - (startedAt.get(model) ?? -Infinity) < SETTLE) return // a clip's reset still on its way (see Resets)
  const was = shown.get(model) ?? 0
  const settled = open === 0 || open === targetOpen()
  if (!resync.has(model) && Math.abs(open - was) < STEP && !(settled && open !== was)) return
  const a = Animator.getMutableOrNull(model)
  if (!a) return
  shown.set(model, open)
  resync.delete(model)
  for (const s of a.states) {
    if (s.playing) s.shouldReset = false // so this and later updates don't restart the clip
    s.weight = s.clip.endsWith(TALK) ? open : 1 - open // see Weights
  }
}
