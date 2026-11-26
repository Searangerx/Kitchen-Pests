// Client-only effects: flames, steam, puffs and splashes driven by the synced ChefState and ChainState.
// Nothing here is synced or read by the server. Bursts play on LIVE changes only (a chain's seq moving on after we
// first saw it, or the chef's mode changing after we first saw it), so a late joiner gets no burst of old effects;
// steady effects (the burner flame, the soup steam) simply follow the current state.
//
// Budget (particle-system skill: <= 8 emitters, <= 1,000 live particles per scene; 10 emitters is the hard mobile cap).
// Emitters only exist while they are needed (counted as ParticleSystem components):
//   this pool: POOL_SIZE x SLOT_MAX_PARTICLES = 3 x 130, always there                 3 emitters, 390 particles
//   main.composite flood: Tap Splash 40 + Overflow Drips 40 + Fall Splash 90 + Fall Mist 30, only while that water
//     shows (chains/draw-kit.ts emit)                                                0-4 emitters, 0-200 particles
//   ./chef/ending.ts confetti, only in the feast ('won')                              0-1 emitter,  0-350 particles
//   ../updraft.ts steam over the updraft zones: 60 each, as many as fit under 8 (nearest zones first; none in 'won')
//                                                                                    0-2 emitters, 0-120 particles
//   worst cases: flooding in the fight 3 + 4 + 0 + 1 = 8 emitters, 390 + 200 + 60 = 650 particles;
//                the feast with the flood still running 3 + 4 + 1 + 0 = 8, 390 + 200 + 350 = 940;
//                the feast, dry 3 + 0 + 1 + 2 = 6, 390 + 350 + 120 = 860
// Every effect's maxParticles is clamped to SLOT_MAX_PARTICLES, so the pool's share holds whatever plays at once.
// Lights: 7 in main.composite + BURNER_LIGHT here = 8.
//
// Other modules: `burst(kind, position)` plays a one-shot from the pool; they never see the pool itself.
import {
  engine,
  Entity,
  Transform,
  ParticleSystem,
  LightSource,
  PBParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_PlaybackState,
  PBParticleSystem_SimulationSpace
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { ChefState, ChefPose, ChainState } from './chef/shared'
import { burnerLook } from './chains/burner'

// ---------------------------------------------------------------------------------------------------------------
// Tunables. Nothing here has been seen in-world yet: every position, size and colour is a first guess.
// ---------------------------------------------------------------------------------------------------------------
const POOL_SIZE = 3 // pooled emitter entities; never raise without re-doing the budget above
const SLOT_MAX_PARTICLES = 130 // per pooled emitter (3 x 130 = 390)
const SOFT_DOT = 'assets/images/soft_dot.png' // 64x64 soft white dot (made with Blender for this file)
const DROPLET = 'assets/Models/kitchen/droplet.png' // the water emitters' sprite in main.composite

// Cone emitters spray along the entity's local +Z, so the emitter ENTITY is rotated to aim them.
const UP = Quaternion.fromEulerDegrees(-90, 0, 0)
const DOWN = Quaternion.fromEulerDegrees(90, 0, 0)

// Burner. The "Burner Flame" piece (shown by chains/burner.draw.ts) sits at "Burner Knob" + HOT_RING_OFFSET; this is
// a copy of that offset (keep in step if the ring moves). FLAME_AT in chains/burner.ts is the same spot.
const HOT_RING_OFFSET = Vector3.create(-4.4588, 3.0244, 4.2) // knob (57.06, 12.13, 81.2) -> ring (52.6, 15.15, 85.4)
const FLAME_LIFT = 0.15 // emitter this far above the ring's top
const FLAME = {
  radius: 2.0, // cone base: about the ring (2.6)
  rate: 90, // x lifetime 0.9 = ~81 live
  lifetime: 0.9,
  size: { start: 0.9, end: 1.6 },
  speed: { start: 1.5, end: 3 },
  colourBorn: Color4.create(1, 0.85, 0.3, 0.9), // yellow core
  colourDie: Color4.create(1, 0.15, 0.02, 0) // red, faded out
}
const BURNER_LIGHT = {
  lift: 3, // metres above the ring
  colour: Color3.create(1, 0.55, 0.2),
  intensity: 120000, // candela (the range hood light is 500000)
  range: 22,
  flicker: 0.1, // +-10% of intensity, smooth (a candle, not a strobe)
  updateEvery: 0.07 // seconds between intensity updates
}
const BURN_SMOKE_DELAY = 0.8 // seconds after mode 'burn' starts: his hand on the ring
const BURN_SMOKE_LIFT = 1 // smoke puff this far above the ring

// Soup steam over "Stockpot" (lowest priority: only when a pooled emitter is free). The "Steam Column" entity is
// the player lift in index.ts; it is left alone, this only adds visuals rising through it.
const STEAM_OFFSET = Vector3.create(0, 7, 0) // from the Stockpot's origin to just above its rim (salt tips in at +7.4)
const STEAM = {
  radius: 3,
  rate: 12, // x lifetime 4 = ~48 live
  lifetime: 4,
  size: { start: 2, end: 3 },
  speed: { start: 0.8, end: 1.6 },
  colour: Color4.create(1, 1, 1, 0.22)
}

// Salt into the soup: from the cap of the toppled shaker on the range's overshelf (chains/burner.draw.ts: home
// (62, 24.6, 92.2) + SALT_TIP_OFFSET, turned -95 about x) down into the pot (62, 15.95, 88).
const SALT_FROM_POT = Vector3.create(0, 9.55, 1.1) // the cap, from the Stockpot's origin
const SALT_DELAY = 0.4 // the shaker's topple (0.45 s) is nearly done

// Pantry: copies of CHEF_HEAD / CAN_LANDINGS in chains/pantry.draw.ts (keep in step).
const PANTRY_HEAD = Vector3.create(19, 27, 60) // the cans and flour hit him here
const FLOUR_DELAY = 0.85 // the flour sack's tumble reaches his head (0.3 s delay + 0.3 + 0.25)
const CANS_LAND = Vector3.create(25, 0.3, 60.75) // middle of the four can landings
const CANS_LAND_BOX = Vector3.create(5, 0.4, 13) // spread over all four
const DUST_DELAY = 1.15 // first bounce of the cans on the floor

// Flood slip: a splash at his feet.
const SLIP_DELAY = 0.2
const SLIP_HEIGHT = 0.3

// He fixes a mess (mode 'fix', then the chain's mess clears): a sparkle where it was.
// 'tap' is the flood chain's mess at (122.1, 41) in chains/flood.ts; the height is a guess (worktop 14.4 + tap).
// 'cans' is the pantry's mess (cans out while the tin is full): the middle of the top shelf's cans.
// 'frost' is the walk-in's (thermostat turned cold with the door open): the thermostat beside the doorway.
const FIX_AT: Record<string, Vector3 | 'ring'> = { flame: 'ring', tap: Vector3.create(122.1, 17, 41), cans: Vector3.create(9, 30, 56), frost: Vector3.create(3.2, 18.5, 24) }
const FIX_WINDOW = 2.5 // seconds: a mess clearing this soon after he was in mode 'fix' counts as his fix

// Priorities: a higher one may take a lower one's emitter. Steam never takes one.
const PRIO = { fading: -1, steam: 0, burst: 50, flame: 90 }

// ---------------------------------------------------------------------------------------------------------------
// Burst presets. size scales sizes, speeds and shapes together.
// ---------------------------------------------------------------------------------------------------------------
export type FxKind = 'splash' | 'dust' | 'flour' | 'smoke' | 'sparkle' | 'frost' | 'pepper' | 'salt'

type Preset = { config: PBParticleSystem; rotation: Quaternion; seconds: number }
const once = (count: number, cycles = 1, interval = 0.01) => ({ values: [{ time: 0, count, cycles, interval, probability: 1 }] })
const range = (a: number, b: number, k = 1) => ({ start: a * k, end: b * k })

function preset(kind: FxKind, k: number): Preset {
  const base = {
    active: true,
    loop: false,
    prewarm: false,
    rate: 0,
    billboard: true,
    texture: { src: SOFT_DOT },
    blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  }
  switch (kind) {
    case 'splash': // water thrown up and out, falling back
      return {
        rotation: UP,
        seconds: 1.6,
        config: {
          ...base,
          texture: { src: DROPLET },
          lifetime: 1.4,
          gravity: 1.2,
          initialSize: range(0.4, 0.9, k),
          sizeOverTime: range(1, 0.4),
          initialVelocitySpeed: range(6, 11, k),
          initialColor: { start: Color4.create(0.75, 0.9, 1, 0.95), end: Color4.create(0.55, 0.8, 1, 0.9) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Cone({ angle: 60, radius: 3 * k }),
          bursts: once(120)
        }
      }
    case 'dust': // grey-brown puff low along the floor
      return {
        rotation: UP,
        seconds: 2.2,
        config: {
          ...base,
          lifetime: 2,
          gravity: -0.05,
          initialSize: range(1.2, 2.2, k),
          sizeOverTime: range(1, 2.2),
          initialVelocitySpeed: range(0.8, 2, k),
          limitVelocity: { speed: 1.5 * k, dampen: 0.3 },
          initialColor: { start: Color4.create(0.75, 0.68, 0.58, 0.6), end: Color4.create(0.6, 0.55, 0.48, 0.5) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Cone({ angle: 80, radius: 2 * k }),
          bursts: once(60)
        }
      }
    case 'flour': // big white cloud
      return {
        rotation: UP,
        seconds: 3,
        config: {
          ...base,
          lifetime: 2.8,
          gravity: 0.05,
          initialSize: range(1.5, 3, k),
          sizeOverTime: range(1, 2.5),
          initialVelocitySpeed: range(2, 6, k),
          limitVelocity: { speed: 2 * k, dampen: 0.25 },
          initialColor: { start: Color4.create(1, 1, 0.97, 0.85), end: Color4.create(0.95, 0.94, 0.9, 0.7) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Sphere({ radius: 2 * k }),
          bursts: once(110)
        }
      }
    case 'smoke': // dark grey wisps rising
      return {
        rotation: UP,
        seconds: 2.6,
        config: {
          ...base,
          lifetime: 2.4,
          gravity: -0.25,
          initialSize: range(0.8, 1.5, k),
          sizeOverTime: range(1, 3),
          initialVelocitySpeed: range(1, 2.5, k),
          initialColor: { start: Color4.create(0.35, 0.33, 0.32, 0.7), end: Color4.create(0.5, 0.48, 0.46, 0.6) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Cone({ angle: 20, radius: 1.2 * k }),
          bursts: once(14, 4, 0.12)
        }
      }
    case 'sparkle': // little additive glints
      return {
        rotation: UP,
        seconds: 1.3,
        config: {
          ...base,
          blendMode: PBParticleSystem_BlendMode.PSB_ADD,
          lifetime: 1.1,
          initialSize: range(0.25, 0.6, k),
          sizeOverTime: range(1, 0),
          initialVelocitySpeed: range(1, 3, k),
          initialColor: { start: Color4.create(1, 0.95, 0.6, 1), end: Color4.create(0.8, 0.95, 1, 1) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Sphere({ radius: 1.5 * k }),
          bursts: once(40)
        }
      }
    case 'frost': // pale blue cold puff
      return {
        rotation: UP,
        seconds: 2,
        config: {
          ...base,
          lifetime: 1.8,
          gravity: 0.1,
          initialSize: range(0.8, 1.6, k),
          sizeOverTime: range(1, 2),
          initialVelocitySpeed: range(1.5, 3.5, k),
          limitVelocity: { speed: 1.5 * k, dampen: 0.3 },
          initialColor: { start: Color4.create(0.85, 0.95, 1, 0.8), end: Color4.create(0.7, 0.88, 1, 0.7) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Sphere({ radius: 1.5 * k }),
          bursts: once(70)
        }
      }
    case 'pepper': // dark specks thrown out, falling
      return {
        rotation: UP,
        seconds: 1.8,
        config: {
          ...base,
          lifetime: 1.6,
          gravity: 0.6,
          initialSize: range(0.12, 0.25, k),
          initialVelocitySpeed: range(2, 5, k),
          initialColor: { start: Color4.create(0.12, 0.1, 0.08, 1), end: Color4.create(0.25, 0.2, 0.15, 1) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
          shape: ParticleSystem.Shape.Sphere({ radius: 1 * k }),
          bursts: once(90)
        }
      }
    case 'salt': // short stream of white grains, pointing down
      return {
        rotation: DOWN,
        seconds: 2.4,
        config: {
          ...base,
          lifetime: 1,
          gravity: 1,
          initialSize: range(0.1, 0.2, k),
          initialVelocitySpeed: range(1.5, 2.5, k),
          initialColor: { start: Color4.create(1, 1, 1, 1), end: Color4.create(0.92, 0.92, 0.95, 1) },
          colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0.6) },
          shape: ParticleSystem.Shape.Cone({ angle: 6, radius: 0.15 * k }),
          bursts: once(6, 16, 0.08) // 96 grains over ~1.3 s
        }
      }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The pool
// ---------------------------------------------------------------------------------------------------------------
type Slot = { e: Entity; owner: string; prio: number; since: number; freeAt: number; playNext: boolean }
const slots: Slot[] = []
let now = 0
const log = (msg: string) => console.log(`[fx] ${msg}`)

function makePool() {
  for (let i = 0; i < POOL_SIZE; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(8, -20, 8) })
    ParticleSystem.create(e, { active: false, rate: 0, maxParticles: 1, playbackState: PBParticleSystem_PlaybackState.PS_STOPPED })
    slots.push({ e, owner: '', prio: PRIO.fading, since: 0, freeAt: 0, playNext: false })
  }
}

/** A free emitter, or (if allowed) the lowest-priority, oldest one below `prio`. */
function take(owner: string, prio: number, evict: boolean): Slot | null {
  const free = slots.find((s) => s.owner === '')
  let slot: Slot | null = free ?? null
  if (!slot && evict) {
    for (const s of slots) {
      if (s.prio >= prio && !(s.prio === PRIO.burst && prio === PRIO.burst)) continue // bursts may replace older bursts
      if (!slot || s.prio < slot.prio || (s.prio === slot.prio && s.since < slot.since)) slot = s
    }
  }
  if (!slot) return null
  if (slot.owner) log(`${owner} takes the emitter from ${slot.owner}`)
  slot.owner = owner
  slot.prio = prio
  slot.since = now
  slot.freeAt = 0
  return slot
}

/** Point the emitter, load the config stopped, and start it next frame (stop -> play restarts the bursts). */
function load(slot: Slot, config: PBParticleSystem, position: Vector3, rotation: Quaternion) {
  Transform.createOrReplace(slot.e, { position, rotation })
  ParticleSystem.createOrReplace(slot.e, {
    ...config,
    maxParticles: Math.min(config.maxParticles ?? SLOT_MAX_PARTICLES, SLOT_MAX_PARTICLES),
    playbackState: PBParticleSystem_PlaybackState.PS_STOPPED
  })
  slot.playNext = true
}

function free(slot: Slot) {
  const ps = ParticleSystem.getMutable(slot.e)
  ps.active = false
  ps.playbackState = PBParticleSystem_PlaybackState.PS_STOPPED
  slot.owner = ''
  slot.prio = PRIO.fading
  slot.freeAt = 0
  slot.playNext = false
}

/** Stop emitting but let the live particles finish, then free it (a burst may take it meanwhile). */
function fade(slot: Slot, seconds: number) {
  ParticleSystem.getMutable(slot.e).active = false
  slot.owner = 'fading'
  slot.prio = PRIO.fading
  slot.freeAt = now + seconds
  slot.playNext = false
}

/** One-shot effect at a world position. Safe to call from any client module; does nothing before setupFx(). */
export function burst(kind: FxKind, position: Vector3, size = 1) {
  if (!slots.length) return
  const p = preset(kind, size)
  const slot = take(kind, PRIO.burst, true)
  if (!slot) return
  load(slot, p.config, position, p.rotation)
  slot.freeAt = now + p.seconds
}

const later: { at: number; run: () => void }[] = []
const after = (seconds: number, run: () => void) => later.push({ at: now + seconds, run })

// ---------------------------------------------------------------------------------------------------------------
// Steady effects
// ---------------------------------------------------------------------------------------------------------------
function flameConfig(): PBParticleSystem {
  return {
    active: true,
    loop: true,
    prewarm: false,
    rate: FLAME.rate,
    lifetime: FLAME.lifetime,
    maxParticles: 100,
    gravity: -0.3,
    initialSize: FLAME.size,
    sizeOverTime: { start: 1, end: 0.2 },
    initialVelocitySpeed: FLAME.speed,
    initialColor: { start: FLAME.colourBorn, end: Color4.create(1, 0.6, 0.15, 0.9) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: FLAME.colourDie },
    texture: { src: SOFT_DOT },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    billboard: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Cone({ angle: 12, radius: FLAME.radius })
  }
}

function steamConfig(): PBParticleSystem {
  return {
    active: true,
    loop: true,
    prewarm: false, // fades in when it gets an emitter back after a burst
    rate: STEAM.rate,
    lifetime: STEAM.lifetime,
    maxParticles: 60,
    gravity: -0.15,
    initialSize: STEAM.size,
    sizeOverTime: { start: 0.6, end: 2.2 },
    initialVelocitySpeed: STEAM.speed,
    initialColor: { start: STEAM.colour, end: STEAM.colour },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) }, // fades as it rises
    texture: { src: SOFT_DOT },
    blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
    billboard: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Cone({ angle: 10, radius: STEAM.radius })
  }
}

// ---------------------------------------------------------------------------------------------------------------
export function setupFx() {
  makePool()

  let ring: Vector3 | null = null // the hot ring's top, world space
  let pot: Vector3 | null = null
  let light: Entity | null = null
  let lightOn = false
  let lightClock = 0

  // what we last saw (undefined = not seen yet: the first value is what was there when we arrived)
  let chefMode: string | undefined
  let fixSeenAt = -100
  const seen = new Map<string, { seq: number; step: string; mess: string }>()

  const findPieces = () => {
    if (!ring) {
      const knob = engine.getEntityOrNullByName('Burner Knob')
      if (knob) {
        ring = Vector3.add(Transform.get(knob).position, HOT_RING_OFFSET)
        light = engine.addEntity()
        Transform.create(light, { position: Vector3.add(ring, Vector3.create(0, BURNER_LIGHT.lift, 0)) })
        LightSource.create(light, {
          type: LightSource.Type.Point({}),
          active: false,
          color: BURNER_LIGHT.colour,
          intensity: BURNER_LIGHT.intensity,
          range: BURNER_LIGHT.range,
          shadow: false
        })
      }
    }
    if (!pot) {
      const p = engine.getEntityOrNullByName('Stockpot')
      if (p) pot = Vector3.add(Transform.get(p).position, STEAM_OFFSET)
    }
  }

  const chefFeet = () => {
    for (const [, pose] of engine.getEntitiesWith(ChefPose)) return Vector3.create(pose.x, SLIP_HEIGHT, pose.z)
    return null
  }

  // ---- reactions to live changes ----
  const onChefMode = (mode: string, was: string) => {
    if (mode === was) return
    if (mode === 'fix') fixSeenAt = now
    if (mode === 'burn' && ring) {
      const at = Vector3.add(ring, Vector3.create(0, BURN_SMOKE_LIFT, 0))
      after(BURN_SMOKE_DELAY, () => burst('smoke', at))
    }
    if (mode === 'slip') {
      after(SLIP_DELAY, () => {
        const at = chefFeet()
        if (at) burst('splash', at, 1.4)
      })
    }
  }

  const onChain = (id: string, step: string, mess: string, was: { step: string; mess: string }) => {
    if (id === 'burner' && step === 'salted' && was.step === 'salt' && pot) {
      const from = Vector3.add(Vector3.subtract(pot, STEAM_OFFSET), SALT_FROM_POT)
      after(SALT_DELAY, () => burst('salt', from))
    }
    if (id === 'pantry' && step === 'fallen' && was.step !== 'fallen') {
      after(FLOUR_DELAY, () => burst('flour', PANTRY_HEAD, 1.5))
      after(DUST_DELAY, () => dustOverCans())
    }
    if (was.mess && !mess && now - fixSeenAt < FIX_WINDOW) {
      const where = FIX_AT[was.mess]
      const at = where === 'ring' ? (ring ? Vector3.add(ring, Vector3.create(0, 1, 0)) : null) : where ?? null
      if (at) burst(was.mess === 'flame' ? 'smoke' : 'sparkle', at)
    }
  }

  const dustOverCans = () => {
    const p = preset('dust', 1.3)
    const slot = take('dust', PRIO.burst, true)
    if (!slot) return
    load(slot, { ...p.config, shape: ParticleSystem.Shape.Box({ size: CANS_LAND_BOX }) }, CANS_LAND, p.rotation)
    slot.freeAt = now + p.seconds
  }

  engine.addSystem((dt) => {
    now += dt
    findPieces()

    // start emitters loaded last frame; free finished ones
    for (const s of slots) {
      if (s.playNext) {
        ParticleSystem.getMutable(s.e).playbackState = PBParticleSystem_PlaybackState.PS_PLAYING
        s.playNext = false
      } else if (s.freeAt && now >= s.freeAt) free(s)
    }

    // delayed bursts
    for (let i = later.length - 1; i >= 0; i--) {
      if (now < later[i].at) continue
      const run = later[i].run
      later.splice(i, 1)
      run()
    }

    // chef mode
    for (const [, st] of engine.getEntitiesWith(ChefState)) {
      if (chefMode !== undefined) onChefMode(st.mode, chefMode)
      chefMode = st.mode
    }

    // chains (live = seq moved on after the first value we saw)
    let burnerOn = false
    for (const [, c] of engine.getEntitiesWith(ChainState)) {
      if (c.id === 'burner') burnerOn = burnerLook.on({ step: c.step, flags: c.flags, mess: c.mess, wise: c.wise })
      const was = seen.get(c.id)
      if (was && was.seq === c.seq) continue
      seen.set(c.id, { seq: c.seq, step: c.step, mess: c.mess })
      if (was) onChain(c.id, c.step, c.mess, was)
    }

    // burner flame + light (state, so a late joiner sees it too)
    const flameSlot = slots.find((s) => s.owner === 'flame')
    if (burnerOn && ring && !flameSlot) {
      const slot = take('flame', PRIO.flame, true)
      if (slot) load(slot, flameConfig(), Vector3.add(ring, Vector3.create(0, FLAME_LIFT, 0)), UP)
    } else if (!burnerOn && flameSlot) fade(flameSlot, FLAME.lifetime)
    if (light && burnerOn !== lightOn) {
      lightOn = burnerOn
      LightSource.getMutable(light).active = burnerOn
    }
    if (light && lightOn) {
      lightClock += dt
      if (lightClock >= BURNER_LIGHT.updateEvery) {
        lightClock = 0
        const wobble = Math.sin(now * 7.3) * 0.6 + Math.sin(now * 3.1 + 1.7) * 0.4
        LightSource.getMutable(light).intensity = BURNER_LIGHT.intensity * (1 + BURNER_LIGHT.flicker * wobble)
      }
    }
    // (the soup steam is gone from the pool: the Steam Column's updraft steam rises out of the pot,
    // ../updraft.ts, on its own emitter, so the pool's three slots are all for bursts and the flame)
  })
  log(`pool of ${POOL_SIZE} emitters, ${SLOT_MAX_PARTICLES} particles each`)
}
