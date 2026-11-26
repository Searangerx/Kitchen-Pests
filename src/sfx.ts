// Client-only sound (draft, not yet heard in-world): trap, lure, chef and player sounds plus music,
// driven by the synced ChefState and ChainState, in the style of ./fx.ts. Nothing here is synced or read by the server.
// One-shots play on LIVE changes only (a chain's seq moving on after we first saw it, the chef's mode / phase / hits
// changing after we first saw them), so a late joiner gets no burst of old sounds; loops (running tap, burner hiss,
// blender, radio, ticking timer) simply follow the current state, so a late joiner hears what is going on now.
//
// Files: OGG Vorbis 44.1 kHz (gapless loops; mp3 adds encoder padding that clicks at a loop point). SFX mono, music
// stereo. Made with Stable Audio 3 and picked by measurement only: every clip still needs the owner's ears.
// The table below matches the audio staging manifest.json (same ids, files, volumes, loop and spatial flags).
//
// Missing files are tolerated: every clip is pre-loaded with AssetLoad; a NOT_FOUND / error from that, or an
// MS_ERROR from an AudioSource, marks the clip missing (logged once) and it is skipped from then on.
//
// Positional sounds and the very wide falloff: PBAudioSource has no distance fields, and the Explorer leaves Unity's
// default log rolloff (1/d from 1 m), so a sound at the 28 m chef's feet 40 m away is ~-32 dB. With PROXY on, a
// positional sound is played from a point PROXY_DISTANCE metres from the camera in the true direction (so it still
// pans), and its volume follows FALLOFF instead (a gentle kitchen-sized curve). Loops are re-placed as you move.
//
// Pool: up to POOL_SIZE one-shot entities used round robin, one entity per loop, one global UI entity, two stinger
// entities (alternated, so one stinger never cuts another off), and the music: one entity per station and track (intro,
// sneak, chase) whose volumes are eased, which is the crossfade. Every source is made with a real clip (one-shot, UI and
// stinger sources on their first play), never an empty audioClipUrl.
// Levels (review): the music sits at ~0.3 and the proxy is 1.2 m from the camera (1/d rolloff ~0.83), so
// trap and chef one-shots are clearly above the music.
//
// Music = the Kitchen Radio (owner; rules in ./chains/lures.ts and lure-rules.ts): the radio's ChainState
// flags say which of the four stations (RADIO_STATIONS, one per music direction) is on. While its lure is going the
// radio is on static: the music ducks out (MUSIC_DUCK) and loop_radio_static hisses from the radio. A station change
// waits for the old station to fall silent before the new one fades in, so only one station's sources ever play.
// The intro cue keeps the station it started on until the cinematic ends.
//
// Other modules: `sfx(id, at?)` plays a one-shot (e.g. from the cinematic); safe before setupSfx() (does nothing).
import { shownStation } from './radio-choice'
import {
  engine,
  Entity,
  Transform,
  AudioSource,
  AssetLoad,
  assetLoadLoadingStateSystem,
  audioEventsSystem
} from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { ChefState, ChefPose, ChainState, CHEF, GRAB } from './chef/shared'
import { burnerLook } from './chains/burner'
import { PLATES_RUNG, PLATES_BROKEN, RUNNING } from './chains/flood'
import { FLOUR_UP, PANTRY_CANS } from './chains/pantry'
import { MITTS_HIDDEN } from './chains/oven'
import { PAN_LOOSE, LID_LOOSE } from './chains/pepper'
import { DOORWAY_AT } from './chains/walkin'
import { RADIO_STATIONS, DEFAULT_STATION, stationOf, onStatic } from './chains/lures'
import { TRAP_LANDS, THROW_SPEED, lobSeconds } from './trap'
import { intro } from './intro'
import { cine } from './cinematic'
import { CHEF_VOICE, INTRO_VOICE } from './chef/voice-lines'
import { carriedAt } from './carried'
import type { VoiceLine } from './chef/voice-lines'
import { NARRATOR } from './narrator-lines'
import type { NarratorLine } from './narrator-lines'
import { startSpeech, stopSpeech } from './chef/mouth'
import { victory } from './chef/ending'

// ---------------------------------------------------------------------------------------------------------------
// The table (keep in step with manifest.json). volume: 0..1 before FALLOFF / MASTER. spatial: positional or global.
// ---------------------------------------------------------------------------------------------------------------
type Clip = { file: string; volume: number; loop: boolean; spatial: boolean }
const A = 'assets/Audio/'
export const SOUNDS = {
  // loops
  loop_tap_running: { file: A + 'sfx/loops/loop_tap_running.ogg', volume: 0.7, loop: true, spatial: true },
  loop_basin_overflow: { file: A + 'sfx/loops/loop_basin_overflow.ogg', volume: 0.7, loop: true, spatial: true },
  loop_burner_hiss: { file: A + 'sfx/loops/loop_burner_hiss.ogg', volume: 0.55, loop: true, spatial: true },
  loop_blender: { file: A + 'sfx/loops/loop_blender.ogg', volume: 0.8, loop: true, spatial: true },
  loop_radio_static: { file: A + 'sfx/loops/loop_radio_static.ogg', volume: 0.7, loop: true, spatial: true }, // the dial turned (Stable Audio 3)
  loop_timer_tick: { file: A + 'sfx/loops/loop_timer_tick.ogg', volume: 0.6, loop: true, spatial: true },
  loop_kitchen_ambience: { file: A + 'sfx/loops/loop_kitchen_ambience.ogg', volume: 0.3, loop: true, spatial: false },
  // traps
  sponge_squelch: { file: A + 'sfx/traps/sponge_squelch.ogg', volume: 1, loop: false, spatial: true },
  tap_squeak: { file: A + 'sfx/traps/tap_squeak.ogg', volume: 1, loop: false, spatial: true },
  salt_shake: { file: A + 'sfx/traps/salt_shake.ogg', volume: 1, loop: false, spatial: true },
  knob_click: { file: A + 'sfx/traps/knob_click.ogg', volume: 1, loop: false, spatial: true },
  can_scrape: { file: A + 'sfx/traps/can_scrape.ogg', volume: 1, loop: false, spatial: true },
  flour_sack_thud: { file: A + 'sfx/traps/flour_sack_thud.ogg', volume: 1, loop: false, spatial: true },
  tin_tip: { file: A + 'sfx/traps/tin_tip.ogg', volume: 1, loop: false, spatial: true },
  cans_avalanche: { file: A + 'sfx/traps/cans_avalanche.ogg', volume: 1, loop: false, spatial: true },
  plates_wobble: { file: A + 'sfx/traps/plates_wobble.ogg', volume: 1, loop: false, spatial: true },
  plate_smash: { file: A + 'sfx/traps/plate_smash.ogg', volume: 1, loop: false, spatial: true },
  mop_slosh: { file: A + 'sfx/traps/mop_slosh.ogg', volume: 1, loop: false, spatial: true },
  door_slam: { file: A + 'sfx/traps/door_slam.ogg', volume: 1, loop: false, spatial: true },
  wedge_kick: { file: A + 'sfx/traps/wedge_kick.ogg', volume: 1, loop: false, spatial: true },
  thermostat_click: { file: A + 'sfx/traps/thermostat_click.ogg', volume: 1, loop: false, spatial: true },
  frost_crackle: { file: A + 'sfx/traps/frost_crackle.ogg', volume: 1, loop: false, spatial: true },
  pan_unhook: { file: A + 'sfx/traps/pan_unhook.ogg', volume: 1, loop: false, spatial: true },
  pepper_grind: { file: A + 'sfx/traps/pepper_grind.ogg', volume: 1, loop: false, spatial: true },
  pan_clang: { file: A + 'sfx/traps/pan_clang.ogg', volume: 1, loop: false, spatial: true },
  oven_timer_ring: { file: A + 'sfx/traps/oven_timer_ring.ogg', volume: 1, loop: false, spatial: true },
  oven_timer_wind: { file: A + 'sfx/traps/oven_timer_wind.ogg', volume: 1, loop: false, spatial: true },
  tray_clatter: { file: A + 'sfx/traps/tray_clatter.ogg', volume: 1, loop: false, spatial: true },
  sizzle_hand: { file: A + 'sfx/traps/sizzle_hand.ogg', volume: 1, loop: false, spatial: true },
  mitts_drag: { file: A + 'sfx/traps/mitts_drag.ogg', volume: 1, loop: false, spatial: true },
  // lures
  bell_ding: { file: A + 'sfx/lures/bell_ding.ogg', volume: 1, loop: false, spatial: true },
  blender_on: { file: A + 'sfx/lures/blender_on.ogg', volume: 1, loop: false, spatial: true },
  radio_dial: { file: A + 'sfx/lures/radio_dial.ogg', volume: 1, loop: false, spatial: true },
  ticket_pin: { file: A + 'sfx/lures/ticket_pin.ogg', volume: 1, loop: false, spatial: true },
  // chef (sneeze, chef_burn_yelp, chef_grumble are optional non-verbal vocals: drop the file and they're skipped)
  sneeze: { file: A + 'sfx/chef/sneeze.ogg', volume: 1, loop: false, spatial: true },
  door_bang: { file: A + 'sfx/chef/door_bang.ogg', volume: 1, loop: false, spatial: true },
  chef_slip: { file: A + 'sfx/chef/chef_slip.ogg', volume: 1, loop: false, spatial: true },
  chef_bonk: { file: A + 'sfx/chef/chef_bonk.ogg', volume: 1, loop: false, spatial: true },
  chef_burn_yelp: { file: A + 'sfx/chef/chef_burn_yelp.ogg', volume: 1, loop: false, spatial: true },
  chef_shiver: { file: A + 'sfx/chef/chef_shiver.ogg', volume: 1, loop: false, spatial: true },
  chef_grumble: { file: A + 'sfx/chef/chef_grumble.ogg', volume: 1, loop: false, spatial: true },
  chef_footstep: { file: A + 'sfx/chef/chef_footstep.ogg', volume: 0.7, loop: false, spatial: true },
  // player
  player_grabbed: { file: A + 'sfx/player/player_grabbed.ogg', volume: 1, loop: false, spatial: true },
  bucket_slam: { file: A + 'sfx/player/bucket_slam.ogg', volume: 1, loop: false, spatial: true },
  throw_whoosh: { file: A + 'sfx/player/throw_whoosh.ogg', volume: 1, loop: false, spatial: true },
  player_land: { file: A + 'sfx/player/player_land.ogg', volume: 1, loop: false, spatial: true },
  // UI and stingers
  ui_trap_armed: { file: A + 'sfx/ui/ui_trap_armed.ogg', volume: 0.45, loop: false, spatial: false },
  ui_lure_cooldown: { file: A + 'sfx/ui/ui_lure_cooldown.ogg', volume: 0.35, loop: false, spatial: false },
  ui_fight_start: { file: A + 'sfx/ui/ui_fight_start.ogg', volume: 0.8, loop: false, spatial: false },
  ui_time_warning: { file: A + 'sfx/ui/ui_time_warning.ogg', volume: 0.8, loop: false, spatial: false },
  music_hit_jingle: { file: A + 'music/stingers/music_hit_jingle.ogg', volume: 0.7, loop: false, spatial: false },
  music_notice_sting: { file: A + 'music/stingers/music_notice_sting.ogg', volume: 0.6, loop: false, spatial: false },
  music_chase_sting: { file: A + 'music/stingers/music_chase_sting.ogg', volume: 0.7, loop: false, spatial: false },
  music_win: { file: A + 'music/stingers/music_win.ogg', volume: 0.75, loop: false, spatial: false },
  music_lose: { file: A + 'music/stingers/music_lose.ogg', volume: 0.75, loop: false, spatial: false }
} satisfies Record<string, Clip>
export type SoundId = keyof typeof SOUNDS

// Music: every direction (manifest.json music.directions) is a radio station (./chains/lures.ts RADIO_STATIONS).
const MUSIC = {
  intro: { volume: 0.32, loop: false },
  sneak: { volume: 0.28, loop: true },
  chase: { volume: 0.32, loop: true }
}
type Track = keyof typeof MUSIC
const TRACKS = Object.keys(MUSIC) as Track[]
const musicFile = (station: number, k: Track) => {
  const s = RADIO_STATIONS[station]
  return `${A}music/${s.dir}/music_${s.key}_${k}.ogg`
}

// ---------------------------------------------------------------------------------------------------------------
// Tunables (first guesses; nothing here has been heard in-world)
// ---------------------------------------------------------------------------------------------------------------
const MASTER = 1 // everything below
const MUSIC_MASTER = 1
const POOL_SIZE = 8 // one-shot entities, round robin
const PITCH_SPREAD = 0.06 // +-6% on repeated one-shots (not UI or stingers)
const PROXY = true // see the header
const PROXY_DISTANCE = 1.2 // metres from the camera (nearer = louder: Unity's 1/d rolloff from 1 m gives ~0.83 here)
const FALLOFF = { near: 15, far: 130, floor: 0.2 } // full volume within near, easing to floor at far (metres)
const LOOP_REPLACE_EVERY = 0.1 // seconds between loop re-placements / fades
const LOOP_FADE = 0.6 // seconds for a loop to fade in or out
const MUSIC_FADE_IN = 1.2 // seconds
const MUSIC_FADE_OUT = 1.6
const MUSIC_DUCK = 0.35 // seconds: the music cutting out when the dial is turned, or for a station change
const RADIO_WAIT = 5 // seconds to wait for the radio's state on arrival before playing the default station (the intro cue waits too)
const INTRO_CUE_SECONDS = 29 // the intro cue's length; the cinematic runs ~34 s, so the sneak loop fades in under its end
const PRELOAD_BATCH = 40 // paths per AssetLoad entity (audio skill: 40 or fewer)
const STINGERS = 2 // stinger sources, alternated
const CHASE_HOLD = 4 // seconds the chase music stays on after he stops chasing (no flapping)
const CHASE_MODES = ['chase', 'grab', 'carry', 'toss']
const CHASE_MUSIC_FOR_ANYONE = true // false: only while he's after ME
const TIME_WARNINGS = [30] // seconds left
const STEP_WALK = (4 * 0.075 * 29) / 2 // metres between footfalls (Walk clip stride at scale 29 / 2 feet), chef/client.ts
const STEP_RUN = (4 * 0.065 * 29) / 2
const RUN_SPEED = 9.5 // m/s: faster than this is his run (chef/client.ts)

// Where things are (Creator Hub piece names; fallbacks if a piece is missing)
const HOT_RING_OFFSET = Vector3.create(-4.4588, 3.0244, 4.2) // copy of fx.ts / burner.draw.ts
const HEAD = CHEF.eyeHeight // his head, for vocal sounds
const VOICE_VOLUME = 1 // the chef's voiced lines (./chef/voice-lines.ts; clips peak at ~0.85)
const NARRATOR_VOLUME = 1 // Nigel, the intro's narrator (./narrator-lines.ts; clips peak at ~0.85)
const DOORWAY = Vector3.create(DOORWAY_AT.x, 10, DOORWAY_AT.z)
const WATER_FALLBACK = Vector3.create(109.5, 0.5, 41.5) // flood.ts WATER_AT
// Delays (seconds) from the state change to the moment it happens on screen
const D = {
  saltPour: 0.45, // the shaker toppling on the overshelf (burner.draw.ts, 0.45 s)
  burnHand: 0.8, // his hand on the ring (fx.ts BURN_SMOKE_DELAY)
  yelp: 0.95,
  slip: 0.15,
  plugDrop: 0.5, // the sink plug's arc from its carrier's head into the drain (flood.draw.ts PLUG_DROP)
  smash: 0.45,
  bonk: 0.5,
  flourHead: 0.85, // fx.ts FLOUR_DELAY
  cansFall: 0.5,
  sneeze: 0.75, // so the blast lands near the end of PEPPER.sneezeSeconds (2.6 s; the clip has the inhales)
  panFall: 0.35,
  trayOut: 1.2,
  frost: 0.35,
  slam: GRAB.press, // the bucket lands (GrabFloor frame 10)
  whoosh: 14 / 24 // THROW_RELEASE_AT in trap.ts (Throw frame 15)
}
const REPEAT = { doorBang: 1.7, ovenRing: 3.2, mop: 1.4 }

// ---------------------------------------------------------------------------------------------------------------
// Plumbing
// ---------------------------------------------------------------------------------------------------------------
const log = (msg: string) => console.log(`[sfx] ${msg}`)
let ready = false
let now = 0
const missing = new Set<string>()
const reported = new Set<string>()
function markMissing(file: string, why: string) {
  missing.add(file)
  if (!reported.has(file)) {
    reported.add(file)
    log(`skipping ${file} (${why})`)
  }
}

const later: { at: number; run: () => void }[] = []
const after = (seconds: number, run: () => void) => later.push({ at: now + seconds, run })

function camera(): Vector3 | null {
  const t = Transform.getOrNull(engine.CameraEntity) ?? Transform.getOrNull(engine.PlayerEntity)
  return t ? t.position : null
}

/** World position of a scene piece (walks parents; rotation and scale applied). */
function worldOf(e: Entity): Vector3 | null {
  let t = Transform.getOrNull(e)
  if (!t) return null
  let p = Vector3.clone(t.position)
  let guard = 0
  while (t && t.parent !== undefined && guard++ < 16) {
    const parent = Transform.getOrNull(t.parent)
    if (!parent) break
    p = Vector3.add(parent.position, Vector3.rotate(Vector3.multiply(p, parent.scale), parent.rotation))
    t = parent
  }
  return p
}
const pieceCache = new Map<string, Vector3 | null>()
function piece(name: string): Vector3 | null {
  if (pieceCache.has(name)) return pieceCache.get(name) ?? null
  const e = engine.getEntityOrNullByName(name)
  const p = e ? worldOf(e) : null
  if (e) pieceCache.set(name, p) // pieces don't move far; a missing one is looked up again next time
  return p
}

function falloff(d: number) {
  if (d <= FALLOFF.near) return 1
  const u = Math.min(1, (d - FALLOFF.near) / (FALLOFF.far - FALLOFF.near))
  return 1 - (1 - FALLOFF.floor) * u * (2 - u) // ease out
}

/** Where to put the AudioSource for a sound at `at`, and its distance gain. */
function place(at: Vector3 | null): { position: Vector3; gain: number } {
  const cam = camera()
  if (!at || !cam) return { position: cam ?? Vector3.create(0, 0, 0), gain: 1 }
  if (!PROXY) return { position: at, gain: 1 }
  const to = Vector3.subtract(at, cam)
  const d = Vector3.length(to)
  if (d < 0.01) return { position: cam, gain: 1 }
  return { position: Vector3.add(cam, Vector3.scale(to, Math.min(d, PROXY_DISTANCE) / d)), gain: falloff(d) }
}

function makeSource(url: string, global: boolean, loop: boolean): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: Vector3.create(8, 1, 8) }) // every AudioSource needs a Transform (audio-video skill)
  AudioSource.create(e, { audioClipUrl: url, playing: false, loop, volume: 0, global })
  audioEventsSystem.registerAudioEventsEntity(e, (event) => {
    if (event.state === 1 /* MediaState.MS_ERROR */) {
      const url = AudioSource.getOrNull(e)?.audioClipUrl
      if (url) markMissing(url, 'the player could not load it')
    }
  })
  return e
}

// ---- one-shots ----
type Slot = { e: Entity; since: number; until: number }
const pool: Slot[] = []
let uiSource: Entity | null = null
const stingSources: Entity[] = []
let nextSting = 0

/** Play a one-shot. `at`: world position (positional sounds); omitted = at the listener. */
export function sfx(id: SoundId, at?: Vector3 | null, opts: { volume?: number; pitch?: number; vary?: boolean } = {}) {
  if (!ready) return
  const c: Clip = SOUNDS[id]
  if (!c || missing.has(c.file)) return
  const vol = Math.max(0, Math.min(1, c.volume * (opts.volume ?? 1) * MASTER))
  const pitch = opts.pitch ?? (opts.vary === false || !c.spatial ? 1 : 1 + (Math.random() * 2 - 1) * PITCH_SPREAD)
  if (!c.spatial) {
    const isSting = id.startsWith('music_')
    let e: Entity
    if (isSting) {
      // alternate between the stinger sources (made on first use, with this clip)
      if (stingSources.length < STINGERS) stingSources.push(makeSource(c.file, true, false))
      e = stingSources[nextSting % stingSources.length]
      nextSting = (nextSting + 1) % STINGERS
    } else {
      if (!uiSource) uiSource = makeSource(c.file, true, false)
      e = uiSource
    }
    const a = AudioSource.getMutable(e)
    a.volume = vol
    a.pitch = pitch
    AudioSource.playSound(e, c.file)
    return
  }
  // positional: the free (or oldest) slot
  let slot = pool.find((s) => s.until <= now)
  if (!slot && pool.length < POOL_SIZE) {
    slot = { e: makeSource(c.file, false, false), since: -1, until: 0 } // made on first need, with its first clip
    pool.push(slot)
  }
  if (!slot) slot = pool.reduce((a, b) => (a.since <= b.since ? a : b))
  const p = place(at ?? null)
  Transform.getMutable(slot.e).position = p.position
  const a = AudioSource.getMutable(slot.e)
  a.volume = Math.min(1, vol * p.gain)
  a.pitch = pitch
  a.global = false
  AudioSource.playSound(slot.e, c.file)
  slot.since = now
  slot.until = now + 3 // longest one-shot is ~2.6 s
}

// ---- the chef's voice: one source, so a new line replaces the one he was saying instead of talking over it ----
// It also starts his lip sync (./chef/mouth.ts), so his mouth follows exactly what is heard.
let voiceSource: Entity | null = null
let voicePlaying = false
function playVoice(line: VoiceLine, at: Vector3 | null) {
  const file = line.clip
  if (!ready || missing.has(file)) return
  startSpeech(line)
  if (!voiceSource) voiceSource = makeSource(file, at === null, false)
  const p = place(at)
  Transform.getMutable(voiceSource).position = p.position
  const a = AudioSource.getMutable(voiceSource)
  a.global = at === null
  a.volume = Math.min(1, VOICE_VOLUME * p.gain * MASTER)
  a.pitch = 1
  AudioSource.playSound(voiceSource, file)
  voicePlaying = true
}
function stopVoice() {
  if (voiceSource && voicePlaying) AudioSource.stopSound(voiceSource)
  voicePlaying = false
  stopSpeech()
}

// ---- the intro narrator (Nigel): his own global source, so he never cuts the chef off (or the chef him) ----
let narratorSource: Entity | null = null
let narratorPlaying = false
function playNarrator(line: NarratorLine) {
  if (!ready || missing.has(line.clip)) return
  if (!narratorSource) narratorSource = makeSource(line.clip, true, false)
  const a = AudioSource.getMutable(narratorSource)
  a.volume = Math.min(1, NARRATOR_VOLUME * MASTER)
  a.pitch = 1
  AudioSource.playSound(narratorSource, line.clip)
  narratorPlaying = true
}
function stopNarrator() {
  if (narratorSource && narratorPlaying) AudioSource.stopSound(narratorSource)
  narratorPlaying = false
}

// ---- loops: one entity each, faded in and out, re-placed as the listener moves ----
type LoopId = 'loop_tap_running' | 'loop_basin_overflow' | 'loop_burner_hiss' | 'loop_blender' | 'loop_radio_static' | 'loop_timer_tick' | 'loop_kitchen_ambience'
type LoopSlot = { e: Entity; level: number; on: boolean; at: Vector3 | null; playing: boolean; written: number }
const loops = new Map<LoopId, LoopSlot>()
function setLoop(id: LoopId, on: boolean, at: Vector3 | null) {
  let l = loops.get(id)
  if (!l) {
    if (!on) return
    l = { e: makeSource(SOUNDS[id].file, !SOUNDS[id].spatial, true), level: 0, on: false, at: null, playing: false, written: -1 }
    loops.set(id, l)
  }
  l.on = on
  if (at) l.at = at
}
function updateLoops(dt: number) {
  for (const [id, l] of loops) {
    const c = SOUNDS[id]
    if (missing.has(c.file)) continue
    l.level = Math.max(0, Math.min(1, l.level + (l.on ? dt : -dt) / LOOP_FADE))
    if (l.level > 0 && !l.playing) {
      const a = AudioSource.getMutable(l.e)
      a.volume = 0
      a.loop = true
      AudioSource.playSound(l.e, c.file)
      l.playing = true
    }
    if (l.level <= 0 && l.playing) {
      AudioSource.stopSound(l.e)
      l.playing = false
      l.written = -1
      continue
    }
    if (!l.playing) continue
    let gain = 1
    if (c.spatial) {
      const p = place(l.at)
      Transform.getMutable(l.e).position = p.position
      gain = p.gain
    }
    const v = Math.min(1, c.volume * MASTER * gain * l.level)
    if (Math.abs(v - l.written) > 0.01) {
      AudioSource.getMutable(l.e).volume = v
      l.written = v
    }
  }
}

// ---- repeaters: a one-shot every n seconds while a state holds (door banging, oven ringing, mopping) ----
type Repeater = { id: SoundId; every: number; when: () => boolean; at: () => Vector3 | null; next: number }
const repeaters: Repeater[] = []
function updateRepeaters() {
  for (const r of repeaters) {
    if (!r.when()) {
      r.next = 0
      continue
    }
    if (r.next === 0) r.next = now // starts at once
    if (now >= r.next) {
      sfx(r.id, r.at())
      r.next = now + r.every
    }
  }
}

// ---- music: one entity per station and track, volumes eased (the crossfade) ----
// fresh: start from the top next time (its station was left), else the sneak loop resumes where it was paused
type MusicSlot = { e: Entity; station: number; track: Track; file: string; level: number; playing: boolean; written: number; fresh: boolean }
const music: MusicSlot[] = []
/** station: the one on; want: its track (null: silence); duck: fade out quickly (the dial was turned). */
function updateMusic(dt: number, station: number, want: Track | null, duck: boolean) {
  // only one station's sources ever play: a new station waits for the old one to fall silent
  const oldStillOn = music.some((m) => m.station !== station && m.level > 0)
  for (const m of music) {
    if (missing.has(m.file)) continue
    const current = m.station === station
    if (!current) m.fresh = true
    const target = current && !oldStillOn && want === m.track ? 1 : 0
    m.level += target > m.level ? dt / MUSIC_FADE_IN : -dt / (duck || !current ? MUSIC_DUCK : MUSIC_FADE_OUT)
    m.level = Math.max(0, Math.min(1, m.level))
    if (m.level > 0 && !m.playing) {
      AudioSource.getMutable(m.e).volume = 0
      // the sneak loop resumes where it was paused; the chase and intro (and a station just tuned in) from the top
      AudioSource.playSound(m.e, m.file, m.track !== 'sneak' || m.fresh)
      m.playing = true
      m.fresh = false
    } else if (m.level <= 0 && m.playing && !(m.track === 'sneak' && current && want === 'chase')) {
      // (the sneak loop keeps playing silently through a chase, so it eases back in where it was)
      AudioSource.stopSound(m.e, m.track !== 'sneak' || !current) // sneak: pause (keep the cursor) while still on
      m.playing = false
      m.written = -1
    }
    if (!m.playing) continue
    const v = Math.min(1, MUSIC[m.track].volume * MUSIC_MASTER * m.level)
    if (Math.abs(v - m.written) > 0.01) {
      AudioSource.getMutable(m.e).volume = v
      m.written = v
    }
  }
}

function preload() {
  const voice = [...Object.values(CHEF_VOICE), ...Object.values(INTRO_VOICE), ...Object.values(NARRATOR)].map((v) => v.clip)
  const files = [...Object.values(SOUNDS).map((c) => c.file), ...music.map((m) => m.file), ...voice] // every station's tracks
  for (let i = 0; i < files.length; i += PRELOAD_BATCH) {
    const e = engine.addEntity()
    AssetLoad.create(e, { assets: files.slice(i, i + PRELOAD_BATCH) })
    assetLoadLoadingStateSystem.registerAssetLoadLoadingStateEntity(e, (event) => {
      // LoadingState: NOT_FOUND = 2, FINISHED_WITH_ERROR = 3
      if (event.currentState === 2) markMissing(event.asset, 'not found')
      else if (event.currentState === 3) markMissing(event.asset, 'failed to load')
    })
  }
}

// ---------------------------------------------------------------------------------------------------------------
export function setupSfx() {
  // (one-shot, UI and stinger sources are made on their first play, with a real clip)
  RADIO_STATIONS.forEach((_, station) => {
    for (const track of TRACKS) {
      const file = musicFile(station, track)
      music.push({ e: makeSource(file, true, MUSIC[track].loop), station, track, file, level: 0, playing: false, written: -1, fresh: true })
    }
  })
  preload()
  ready = true

  let me = ''
  const myAddress = () => {
    if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
    return me
  }

  // ---- the chef ----
  let feet: Vector3 | null = null
  let yaw = 0
  const head = () => (feet ? Vector3.create(feet.x, HEAD, feet.z) : null)
  const front = (forward: number, up: number) => {
    if (!feet) return null
    const r = (yaw * Math.PI) / 180
    return Vector3.create(feet.x + Math.sin(r) * forward, up, feet.z + Math.cos(r) * forward)
  }
  let lastPose: { x: number; z: number } | null = null
  let stride = 0
  let speed = 0
  let poseClock = 0

  // what we last saw (undefined = not seen yet: the first value is what was there when we arrived)
  let last: { mode: string; phase: string; hits: number; grabId: number; timeLeft: number; startsIn: number } | undefined
  let saysSeen: string | undefined // his line when we last looked (undefined = not seen yet)
  let cineLine = cine.line // the intro's voiced captions (cinematic.ts say)
  let narLine = cine.narLine // the narrator's (cinematic.ts narrate)
  let cineWas = false
  const seen = new Map<string, { seq: number; step: string; flags: number; mess: string; holder: string }>()
  let chaseUntil = -1
  let introStation = -1 // the station the intro cue started on (-1: no cinematic, or not locked yet)
  let introAt = 0 // when the intro cue started
  let anim = '' // his clip override (the mop slosh only plays in his Mop clip)
  let heardStation = -1 // for the log
  let mode = ''
  let phase = 'lobby'
  let target = ''
  const views = new Map<string, { step: string; flags: number; mess: string; wise: boolean }>()
  const step = (id: string) => views.get(id)?.step ?? ''

  // 2026-11-25: the step chime moved to ./trap-progress.ts (it rises a note per step); these calls mark where it was
  const armed = () => {}
  const bit = (was: number, now: number, b: number) => (was & b) === 0 && (now & b) !== 0

  // ---- live chef changes ----
  const onMode = (m: string, was: string) => {
    if (intro.active) return // his stand-in is on screen, not him
    if (m === 'notice' && was !== 'notice') {
      if (target === myAddress()) sfx('music_notice_sting')
      else sfx('music_notice_sting', undefined, { volume: 0.5 })
    }
    if (m === 'chase' && !CHASE_MODES.includes(was) && target === myAddress()) sfx('music_chase_sting')
    if (m === 'slip') after(D.slip, () => sfx('chef_slip', feet))
    if (m === 'bonked') after(D.bonk, () => sfx('chef_bonk', head()))
    if (m === 'burn' || m === 'scald') after(D.yelp, () => sfx('chef_burn_yelp', head()))
    if (m === 'frozen' && was !== 'frozen') after(0.2, () => sfx('chef_shiver', head()))
    if (m === 'sneeze') after(D.sneeze, () => sfx('sneeze', head()))
    if (m === 'routine' && was === 'search') sfx('chef_grumble', head()) // gave up looking
    if (m === 'toss') {
      after(D.whoosh, () => sfx('throw_whoosh', front(4, 27)))
      const from = front(4, 27) ?? TRAP_LANDS
      after(D.whoosh + lobSeconds(from, TRAP_LANDS, THROW_SPEED), () => sfx('player_land', TRAP_LANDS))
    }
  }
  const onGrab = () => {
    if (intro.active) return
    sfx('player_grabbed', front(6, 10))
    after(D.slam, () => sfx('bucket_slam', front(6, 1)))
  }

  // ---- live chain / lure changes ----
  const onChain = (
    id: string,
    v: { step: string; flags: number; mess: string; holder: string },
    was: { step: string; flags: number; mess: string; holder: string }
  ) => {
    const s = v.step
    switch (id) {
      case 'burner':
        if (was.step === 'salt' && s === 'salted') {
          after(D.saltPour, () => sfx('salt_shake', piece('Stockpot') ?? piece('Salt Shaker')))
          armed()
        }
        if (s === 'hot' && (was.step === 'salted' || was.step === 'fetching')) {
          sfx('knob_click', piece('Burner Knob'))
          armed()
        }
        if (!was.mess && v.mess === 'flame') sfx('knob_click', piece('Burner Knob'))
        if (s === 'burnt' && was.step !== 'burnt') after(D.burnHand, () => sfx('sizzle_hand', ring()))
        break
      case 'flood':
        // someone picks the sink plug up: its ring and chain (a stand-in until it has a sound of its own)
        if (!was.holder && v.holder) sfx('pan_unhook', carriedAt('Sink Plug') ?? piece('Dish Tap'), { volume: 0.6, pitch: 1.3 })
        if (was.step === 'plug' && s !== 'plug') {
          // the plug lands in the drain (flood.draw.ts PLUG_DROP: about half a second after its carrier lets go)
          after(D.plugDrop, () => sfx('sponge_squelch', piece('Dish Tap') ?? piece('Dish Sink'), { pitch: 0.8 }))
          armed()
        }
        if ((was.step === 'tap' && s === 'filling') || (!was.mess && v.mess === 'tap')) {
          sfx('tap_squeak', piece('Dish Tap'))
          if (was.step === 'tap') armed()
        }
        if (s === 'mopped' && was.step !== 'mopped') sfx('tap_squeak', piece('Dish Tap'), { volume: 0.7 }) // he turns it off
        if (bit(was.flags, v.flags, PLATES_RUNG)) {
          sfx('plates_wobble', piece('Dirty Plate Stack'))
          armed()
        }
        if (bit(was.flags, v.flags, PLATES_BROKEN)) after(D.smash, () => sfx('plate_smash', feet))
        break
      case 'pantry':
        if (was.step === 'full' && s === 'empty') {
          sfx('tin_tip', piece('Flour Tin'))
          armed()
        }
        PANTRY_CANS.forEach((name, i) => {
          if (bit(was.flags, v.flags, 1 << i)) {
            sfx('can_scrape', piece(name))
            if (s !== 'full') armed() // pushed while the tin is full = a mess, not a step
          }
        })
        if (bit(was.flags, v.flags, FLOUR_UP)) {
          sfx('flour_sack_thud', piece('Flour Sack'))
          armed()
        }
        if (s === 'fallen' && was.step !== 'fallen') {
          after(D.cansFall, () => sfx('cans_avalanche', piece(PANTRY_CANS[1]) ?? head()))
          after(D.flourHead, () => sfx('flour_sack_thud', head()))
        }
        break
      case 'oven':
        if (was.step === 'idle' && s === 'ticking') {
          sfx('oven_timer_wind', piece('Oven Timer'))
          armed()
        }
        if (bit(was.flags, v.flags, MITTS_HIDDEN)) {
          sfx('mitts_drag', piece('Oven Mitts'))
          armed()
        }
        if (s === 'burnt' && was.step !== 'burnt') {
          after(D.burnHand, () => sfx('sizzle_hand', piece('Oven Tray')))
          after(D.trayOut, () => sfx('tray_clatter', piece('Oven Tray')))
        }
        break
      case 'walkin':
        if (was.step === 'wedged' && s === 'kicked') {
          sfx('wedge_kick', piece('Door Wedge'))
          armed()
        }
        if (s === 'shut' && was.step !== 'shut') sfx('door_slam', DOORWAY)
        if ((was.step === 'shut' && s === 'cold') || (!was.mess && v.mess === 'frost')) {
          sfx('thermostat_click', piece('Thermostat Dial'))
          after(D.frost, () => sfx('frost_crackle', DOORWAY))
          if (s === 'cold') armed()
        }
        if (s === 'burst' && was.step !== 'burst') {
          sfx('door_slam', DOORWAY)
          after(0.2, () => sfx('frost_crackle', DOORWAY))
        }
        if (s === 'open' && (was.step === 'shut' || was.step === 'cold')) sfx('door_slam', DOORWAY, { volume: 0.7 })
        break
      case 'pepper':
        if (bit(was.flags, v.flags, PAN_LOOSE)) {
          sfx('pan_unhook', piece('Hook Pan'))
          armed()
        }
        if (bit(was.flags, v.flags, LID_LOOSE)) {
          sfx('pepper_grind', piece('Pepper Mill'), { volume: 0.5, pitch: 1.15 }) // a twist of the lid
          armed()
        }
        if (s === 'seasoning' && was.step !== 'seasoning') sfx('pepper_grind', piece('Pepper Mill'))
        if (s === 'fallen' && was.step !== 'fallen') after(D.panFall, () => sfx('pan_clang', head()))
        break
      // lures (../chains/lures.ts): idle | ringing | answering | cooldown | ignored | off
      case 'blender':
        if (was.step === 'idle' && s === 'ringing') sfx('blender_on', piece('Countertop Blender'))
        lureCommon(s, was.step)
        break
      case 'radio':
        if (was.step === 'idle' && s === 'ringing') sfx('radio_dial', piece('Kitchen Radio') ?? piece('Radio Dial'))
        lureCommon(s, was.step)
        break
      case 'bell':
        if (was.step === 'idle' && s === 'ringing') sfx('bell_ding', piece('Service Bell'))
        lureCommon(s, was.step)
        break
      case 'tickets':
        if (was.step === 'idle' && s === 'ringing') sfx('ticket_pin', piece(`Order Ticket ${Math.max(1, Math.min(3, v.flags))}`))
        lureCommon(s, was.step)
        break
    }
  }
  const lureCommon = (s: string, was: string) => {
    if (s === 'cooldown' && was !== 'cooldown') sfx('ui_lure_cooldown')
    if (s === 'ignored' && was !== 'ignored') sfx('chef_grumble', head()) // "ENOUGH!"
  }
  let ringAt: Vector3 | null = null
  const ring = () => {
    if (!ringAt) {
      const k = piece('Burner Knob')
      if (k) ringAt = Vector3.add(k, HOT_RING_OFFSET)
    }
    return ringAt
  }

  repeaters.push(
    { id: 'door_bang', every: REPEAT.doorBang, when: () => ['shut', 'cold'].includes(step('walkin')) && mode === 'inside', at: () => DOORWAY, next: 0 },
    { id: 'oven_timer_ring', every: REPEAT.ovenRing, when: () => step('oven') === 'ringing', at: () => piece('Oven Timer'), next: 0 },
    { id: 'mop_slosh', every: REPEAT.mop, when: () => step('flood') === 'mopping' && anim === 'Mop', at: () => feet, next: 0 }
  )

  engine.addSystem((dt) => {
    now += dt

    // delayed one-shots
    for (let i = later.length - 1; i >= 0; i--) {
      if (now < later[i].at) continue
      const run = later[i].run
      later.splice(i, 1)
      run()
    }

    // chef
    for (const [e, st] of engine.getEntitiesWith(ChefState)) {
      const pose = ChefPose.getOrNull(e)
      if (pose) {
        feet = Vector3.create(pose.x, 0.3, pose.z)
        yaw = pose.yaw
        poseClock += dt
        if (!lastPose || pose.x !== lastPose.x || pose.z !== lastPose.z) {
          const d = lastPose ? Math.hypot(pose.x - lastPose.x, pose.z - lastPose.z) : 0
          if (d > 15) stride = 0 // a snap, not a walk
          else if (lastPose && poseClock > 0) {
            speed = d / poseClock
            stride += d
            const each = st.mode === 'chase' || speed > RUN_SPEED ? STEP_RUN : STEP_WALK
            if (stride >= each && !intro.active && st.mode !== 'inside' && st.mode !== 'away') {
              stride -= each
              sfx('chef_footstep', feet, { pitch: (speed > RUN_SPEED ? 1.04 : 0.96) + (Math.random() * 2 - 1) * 0.05 })
            }
            stride = Math.min(stride, each)
          }
          lastPose = { x: pose.x, z: pose.z }
          poseClock = 0
        }
      }
      mode = st.mode
      anim = st.anim
      phase = st.phase
      target = st.target
      // his voiced line: live changes only (not the line he was on when we arrived), and not under the intro
      if (st.says !== saysSeen) {
        const line = CHEF_VOICE[st.says]
        // under the victory cinematic the camera isn't where you are: heard full, not from where he stands
        if (saysSeen !== undefined && line && !intro.active && !cine.playing) playVoice(line, victory.letterbox ? null : head())
        saysSeen = st.says
      }
      if (last) {
        if (st.grabId !== last.grabId && st.mode === 'grab') onGrab()
        if (st.mode !== last.mode) onMode(st.mode, last.mode)
        if (st.phase !== last.phase) {
          if (st.phase === 'fight' && last.phase === 'lobby') sfx('ui_fight_start')
          if (st.phase === 'won') sfx('music_win')
          if (st.phase === 'lost') sfx('music_lose')
        }
        if (st.phase === 'fight' && st.hits > last.hits && st.hits < st.needed) sfx('music_hit_jingle')
        if (st.phase === 'lobby' && st.startsIn < last.startsIn && st.startsIn > 0 && st.startsIn <= 3) sfx('ui_time_warning') // 3, 2, 1...
        if (st.phase === 'fight') for (const mark of TIME_WARNINGS) if (last.timeLeft > mark && st.timeLeft <= mark) sfx('ui_time_warning')
      }
      last = { mode: st.mode, phase: st.phase, hits: st.hits, grabId: st.grabId, timeLeft: st.timeLeft, startsIn: st.startsIn }
    }

    // chains and lures (live = seq moved on after the first value we saw)
    for (const [, c] of engine.getEntitiesWith(ChainState)) {
      views.set(c.id, { step: c.step, flags: c.flags, mess: c.mess, wise: c.wise })
      const was = seen.get(c.id)
      if (was && was.seq === c.seq) continue
      seen.set(c.id, { seq: c.seq, step: c.step, flags: c.flags, mess: c.mess, holder: c.holder })
      if (was) onChain(c.id, c, was)
    }

    // loops follow the state (late joiners hear them too)
    const flood = views.get('flood')
    const burner = views.get('burner')
    const lureOn = (id: string) => ['ringing', 'answering'].includes(step(id))
    setLoop('loop_kitchen_ambience', true, null)
    setLoop('loop_tap_running', !!flood && (RUNNING.includes(flood.step) || flood.mess === 'tap'), piece('Dish Tap'))
    setLoop('loop_basin_overflow', !!flood && ['spilling', 'flooding'].includes(flood.step), piece('Dish Sink') ?? piece('Flood Water') ?? WATER_FALLBACK)
    setLoop('loop_burner_hiss', !!burner && burnerLook.on({ step: burner.step, flags: burner.flags, mess: burner.mess, wise: burner.wise }), ring())
    setLoop('loop_blender', lureOn('blender'), piece('Countertop Blender'))
    const radio = views.get('radio')
    const radioStatic = !!radio && onStatic(radio.step)
    setLoop('loop_radio_static', radioStatic, piece('Kitchen Radio') ?? piece('Radio Dial'))
    setLoop('loop_timer_tick', step('oven') === 'ticking', piece('Oven Timer'))
    updateRepeaters()
    updateLoops(dt)

    // music: intro cue while the cinematic plays, then the sneak loop, the chase while he's chasing, silence at the end
    const chasing = CHASE_MODES.includes(mode) && (CHASE_MUSIC_FOR_ANYONE || target === myAddress())
    if (chasing && phase === 'fight') chaseUntil = now + CHASE_HOLD
    // the station: the radio's (the default until its state arrives); the intro cue keeps the one it started on
    let station = shownStation(radio?.flags ?? 0) // the server's, stepped on by this player's song button (./radio-choice.ts)
    // the intro's chef lines (heard everywhere: the camera is on him), cut short if the intro is skipped
    if (cine.line !== cineLine) {
      cineLine = cine.line
      if (cine.playing && cine.voice) playVoice(cine.voice, null)
    }
    if (cine.narLine !== narLine) {
      narLine = cine.narLine
      if (cine.playing && cine.narration) playNarrator(cine.narration)
    }
    if (cineWas && !cine.playing) {
      stopVoice()
      stopNarrator()
    }
    cineWas = cine.playing

    // the intro cue locks its station only once the radio's state is known (or after RADIO_WAIT), so it can't start on
    // the default and switch when the cinematic ends
    if (cine.playing) {
      if (introStation < 0 && (radio || now >= RADIO_WAIT)) {
        introStation = station
        introAt = now
      }
      if (introStation >= 0) station = introStation
    } else introStation = -1
    let want: Track | null = 'sneak'
    let duck = false
    if (!radio && now < RADIO_WAIT) want = null // just arrived: wait a moment for the radio rather than switch
    else if (cine.playing && introStation < 0) want = null // waiting for the radio's station
    else if (cine.playing) want = now - introAt < INTRO_CUE_SECONDS - MUSIC_FADE_IN ? 'intro' : 'sneak' // the cue plays once; the sneak loop takes over under the cinematic's end
    else if (phase === 'won' || phase === 'lost') want = null // the win / lose stinger has the floor
    else if (radioStatic) {
      want = null // the dial's been turned: static, no music
      duck = true
    } else if (phase === 'fight' && now < chaseUntil) want = 'chase'
    updateMusic(dt, station, want, duck)
    if (radio && radio.flags !== heardStation && !radioStatic) {
      heardStation = radio.flags
      log(`radio on ${RADIO_STATIONS[stationOf(radio.flags)].name}`)
    }
  })
  log(`pool of ${POOL_SIZE} one-shot sources; ${RADIO_STATIONS.length} radio stations; proxy ${PROXY ? 'on' : 'off'}`)
}
