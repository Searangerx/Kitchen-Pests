// Steam updrafts (moved out of ./index.ts). Client only. Each zone is a Creator Hub piece ("Steam Column"
// over the stockpot, "Steam Dishwasher" inside the dishwasher) whose Transform IS the zone (centre, scale x = diameter,
// scale y = height); its primitive cylinder is hidden from here (owner: "hide the primitives... particles should mark
// them"), the Transform is kept and read every frame. Inside a zone a continuous upward force lifts the player (1.5x
// while gliding: player-physics). Rising steam marks each zone (soft_dot, the texture ../fx.ts uses), the Steam
// Column's doubling as the soup's steam.
// Particle budget (see the table in ../fx.ts): at most MAX_EMITTERS ParticleSystem components in the scene. Each zone's
// emitter exists only while it fits: every frame the emitters that aren't ours are counted (the fx pool, the flood's
// water while it shows, the confetti), one is kept back for the confetti all through the 'won' phase, and the zones
// nearest the player get what's left. Worst case 8 emitters, ~1000 particles (fx.ts; steam raised to 90 per zone 2026-11-24).
// Catches (./chef/client.ts): holdStill(true) drops every updraft force on the caught player and keeps them off
// until they're released, so a player grabbed in the steam isn't carried up out from under the bucket.
import { engine, Entity, Transform, Physics, ParticleSystem, VisibilityComponent, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace } from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color4 } from '@dcl/sdk/math'
import { ChefState } from './chef/shared'
import { sfx } from './sfx'

const ZONES = ['Steam Column', 'Steam Dishwasher']
const STEAM_FORCE = 35 // continuous upward force inside the steam (1.5x while gliding); 30 at 8x, 40 at 24x
const STEAM_SOUND = { volume: 0.6, pitch: 0.7 } // throw_whoosh, low: the updraft takes you
const MAX_EMITTERS = 8 // the scene's ParticleSystem budget on mobile (10 is the hard limit)
const CONFETTI_RESERVE = 1 // kept free during the feast ('won'): ./chef/ending.ts throws confetti
const SHOW_WITHIN = 90 // metres (flat) from the player: further zones show no steam
const SWITCH_SLACK = 10 // metres: a zone already showing keeps its emitter unless another is this much nearer
const SOFT_DOT = 'assets/images/soft_dot.png'
// The steam: puffs rising the zone's (lifted) height over a lifetime. 2026-11-24 playtest: "more noticeable", so
// denser (10 -> 16/s), more opaque (0.24 -> 0.4) and bigger puffs, with a floor so the small column isn't wispy.
const STEAM = { rate: 16, lifetime: 5, maxParticles: 90, alpha: 0.4, spread: 0.9 /* of the zone's radius */, minK: 0.9 }
// Metres the lift reaches above the zone primitive's top (2026-11-24 playtest: "blows you up a bit higher" at the pot).
// Done here instead of resizing the primitive so the Creator Hub layout stays as it is.
const EXTRA_TOP: Record<string, number> = { 'Steam Column': 4 }
/** The zone's lifting box: the primitive's, with its top raised by EXTRA_TOP. */
function liftBox(name: string, c: Vector3, s: Vector3) {
  const extra = EXTRA_TOP[name] ?? 0
  const bottom = c.y - s.y / 2
  return { bottom, top: c.y + s.y / 2 + extra, height: s.y + extra, radius: s.x / 2 }
}
const UP = Quaternion.fromEulerDegrees(-90, 0, 0) // cones spray along the entity's +Z

let held = false
const inSteam: Record<string, boolean> = {}
const log = (msg: string) => console.log(`[updraft] ${msg}`)

/** A catch is holding this player still: no updraft forces until released (on: drops any acting now). */
export function holdStill(on: boolean) {
  held = on
  if (!on) return
  for (const name of ZONES) {
    const e = engine.getEntityOrNullByName(name)
    if (e && inSteam[name]) Physics.removeForceFromPlayer(e)
    inSteam[name] = false
  }
}
/** True while a catch holds the local player (the mousetrap pads don't fire either). */
export const liftHeld = () => held
/** True while a steam zone is lifting the local player (../towels.ts doesn't learn its hold force then). */
export const inUpdraft = () => Object.values(inSteam).some(Boolean)

type Zone = { name: string; piece: Entity; emitter: Entity; shown: boolean }

function steamFor(scale: Vector3, height: number) {
  const radius = Math.max(1, (scale.x / 2) * STEAM.spread)
  const k = Math.max(STEAM.minK, radius / 4.8) // sizes scale with the zone (the column is 12 across, the dishwasher 7)
  const speed = height / STEAM.lifetime
  return {
    active: true,
    loop: true,
    prewarm: true,
    rate: STEAM.rate,
    lifetime: STEAM.lifetime,
    maxParticles: STEAM.maxParticles,
    gravity: -0.02,
    initialSize: { start: 2.4 * k, end: 3.6 * k },
    sizeOverTime: { start: 0.7, end: 2.2 },
    initialVelocitySpeed: { start: speed * 0.8, end: speed * 1.1 },
    initialColor: { start: Color4.create(1, 1, 1, STEAM.alpha), end: Color4.create(0.92, 0.95, 1, STEAM.alpha) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) }, // fades as it rises
    texture: { src: SOFT_DOT },
    blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
    billboard: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Cone({ angle: 3, radius })
  }
}

export function setupUpdrafts() {
  const zones: Zone[] = []
  const mine = new Set<Entity>()
  for (const name of ZONES) {
    const piece = engine.getEntityOrNullByName(name)
    if (!piece) {
      log(`missing "${name}"`)
      continue
    }
    VisibilityComponent.createOrReplace(piece, { visible: false }) // the primitive goes; its Transform is the zone
    const emitter = engine.addEntity()
    Transform.create(emitter, { position: Vector3.create(8, -20, 8), rotation: UP })
    mine.add(emitter)
    zones.push({ name, piece, emitter, shown: false })
  }

  // the lift (as it was in index.ts), off while a catch holds the player
  engine.addSystem(() => {
    const p = Transform.getOrNull(engine.PlayerEntity)?.position
    if (!p) return
    for (const z of zones) {
      const { position: c, scale: s } = Transform.get(z.piece)
      const box = liftBox(z.name, c, s)
      const inside = !held && Math.hypot(p.x - c.x, p.z - c.z) < box.radius && p.y > box.bottom - 0.5 && p.y < box.top
      if (inside && !inSteam[z.name]) {
        Physics.applyForceToPlayer(z.piece, Vector3.Up(), STEAM_FORCE)
        sfx('throw_whoosh', p, STEAM_SOUND)
        log(`lifting (${z.name})`)
      } else if (!inside && inSteam[z.name]) {
        Physics.removeForceFromPlayer(z.piece)
        log(`out (${z.name})`)
      }
      inSteam[z.name] = inside
    }
  })

  // the steam: as many zones as the emitter budget allows, nearest first. Runs after the regular systems (priority 0),
  // so an emitter the flood switched on this frame is already counted when the budget is worked out.
  engine.addSystem(() => {
    let others = 0
    for (const [e] of engine.getEntitiesWith(ParticleSystem)) if (!mine.has(e)) others++
    let feast = false
    for (const [, st] of engine.getEntitiesWith(ChefState)) feast = st.phase === 'won'
    const room = Math.max(0, MAX_EMITTERS - others - (feast ? CONFETTI_RESERVE : 0))
    const p = Transform.getOrNull(engine.PlayerEntity)?.position
    const ranked = zones
      .map((z) => {
        const c = Transform.get(z.piece).position
        const d = p ? Math.hypot(p.x - c.x, p.z - c.z) : 0
        return { z, d, score: d - (z.shown ? SWITCH_SLACK : 0) }
      })
      .filter((r) => r.d <= SHOW_WITHIN)
      .sort((a, b) => a.score - b.score)
    const want = new Set(ranked.slice(0, room).map((r) => r.z))
    for (const z of zones) {
      const on = want.has(z)
      if (on === z.shown) continue
      z.shown = on
      if (on) {
        const { position: c, scale: s } = Transform.get(z.piece)
        Transform.getMutable(z.emitter).position = Vector3.create(c.x, c.y - s.y / 2 + 0.3, c.z)
        ParticleSystem.createOrReplace(z.emitter, steamFor(s, liftBox(z.name, c, s).height))
      } else ParticleSystem.deleteFrom(z.emitter) // at once: the budget is the point (it's rare: the flood, the feast)
    }
  }, 0)
  log(`${zones.length} zone(s): primitives hidden, steam marks them (budget ${MAX_EMITTERS} emitters)`)
}
