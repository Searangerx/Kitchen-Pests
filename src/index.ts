// Kitchen greybox, pass 4: restaurant kitchen at ~16x. See design/kitchen-greybox.md
// The room itself lives in the Creator Hub (main.composite). This file only adds behaviour to the
// named greybox pieces, reading their positions so they keep working when moved in the editor:
// mouse-hole nooks and pipes (./burrows.ts), mousetrap launch pads, the steam updraft, towel climbs, and a stand-in
// chef (see ./chef/: brain on the Multiplayer Server, drawing and sight on each client). All numbers are first guesses to tune in-world.
import {
  engine,
  Entity,
  Transform,
  MeshCollider,
  Physics,
  Tween,
  EasingFunction
} from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { setupChains } from './traps'
import { setupRadioChoice } from './radio-choice'
import { setupTrapProgress } from './trap-progress'
import { isServer } from '@dcl/sdk/network'
import './chef/shared' // synced chef + trap-chain components and messages: must load before the engine seals
import { setupChefServer } from './chef/server'
import { setupTrapsServer } from './traps-server'
import { setupChefClient } from './chef/client'
import { setupEnding } from './chef/ending'
import { setupDiningDoors } from './chef/doors'
import { setupUi } from './ui'
import { setupIntro } from './intro'
import { setupFx } from './fx'
import { setupSfx, sfx } from './sfx'
import { setupUpdrafts, liftHeld } from './updraft'
import { setupBurrows, holeFront, HOLES } from './burrows'
import { setupTowels } from './towels'
import { setupTowelEmote } from './towel-emote'
import { setupCrouch } from './crouch'
import { setupCarried } from './carried'
import { setupRoof } from './roof'
import { setupRoofServer } from './roof-server'

// ---- Tunables ----
// Scale pass 3: the room is 2x the first greybox (~16x real). Player-sized things
// (holes, pads, drawer steps) keep their size; distances and the chef grew.
// (STEAM_FORCE and the steam's sound moved to ./updraft.ts)
// The alley dumpster's body and rim top out at 5.6 m (owner: "collider for the dumpster is still too
// high"; the old 10.6 was measured against the open lid, 12.1 m, so you stood ~5 m above the garbage). The garbage
// mound (to ~7.5 m) and the open lid (to 12 m) collide through the bin's own mesh (visible mesh collisions on).
const DUMPSTER_FLOOR = 5.6 // metres: the top of the solid box inside the bin (the rim)
// Traversal feel (polish pass; sounds reuse ./sfx.ts ids, nothing here has been seen or heard in-world)
// (mouse-hole tunables, the hole list and their links moved to ./burrows.ts)
const PAD_SNAP = { squash: 0.35, seconds: 0.5 } // the mousetrap model squashes flat and springs back
const PAD_SOUNDS = { snap: { volume: 1, pitch: 0.8 }, whoosh: { volume: 0.7, pitch: 1 } } // knob_click + throw_whoosh

// Launch range grows with the square of launch speed. Guesses for the longer restaurant distances.
const PADS: { name: string; direction: Vector3; strength: number }[] = [
  { name: 'Mousetrap Launch 1', direction: Vector3.create(0, 0.8, 1), strength: 92 }, // front-left, toward the cooking line
  { name: 'Mousetrap Launch 2', direction: Vector3.create(1, 0.45, 0), strength: 95 } // left aisle, across toward the dish pit
]

// Where players come in: a random floor-level hole, after the intro and after each reset (onboarding plan).
const START_HOLES = ['Hole Front', 'Hole Back', 'Hole Left', 'Hole Right', 'Hole Corner', 'Hole Back Right']

// (the towel list and the climb moved to ./towels.ts)

// The chef (route, brain, drawing) lives in ./chef/.

// ---- Helpers ----
let clock = 0
const log = (msg: string) => console.log(`[greybox ${clock.toFixed(1)}s] ${msg}`)

const reportedMissing = new Set<string>()
function find(name: string): Entity | null {
  const e = engine.getEntityOrNullByName(name)
  if (!e && !reportedMissing.has(name)) {
    reportedMissing.add(name)
    log(`missing entity "${name}"`) // once per name, not every frame
  }
  return e
}

function playerPos(): Vector3 | null {
  const t = Transform.getOrNull(engine.PlayerEntity)
  return t ? t.position : null
}


let moving = false // a scripted player move is running
async function movePlayer(to: Vector3, lookAt: Vector3, seconds: number) {
  moving = true
  try {
    await movePlayerTo({ newRelativePosition: to, cameraTarget: lookAt, duration: seconds })
  } finally {
    moving = false
  }
}

/** Pops the player out of a random start hole, facing into the kitchen. */
async function spawnAtRandomHole() {
  const name = START_HOLES[Math.floor(Math.random() * START_HOLES.length)]
  if (!HOLES[name] || !find(name)) return
  const front = holeFront(name)
  if (!front) return
  log(`start: out of ${name}`)
  await movePlayer(front.at, front.look, 0)
}

export function main() {
  // The chef's brain runs on the Multiplayer Server; everything below it is client-side.
  if (isServer()) {
    setupTrapsServer()
    setupChefServer()
    setupRoofServer() // the ROOF RAT list (roof easter egg)
    return
  }
  setupChefClient()
  setupEnding()
  setupDiningDoors() // the leaves he storms out through on a win
  setupUi()
  setupFx()
  setupSfx()
  setupIntro(spawnAtRandomHole)

  engine.addSystem((dt) => {
    clock += dt
  })

  // ---- Trap chains: rules in ./chains/, client glue in ./traps.ts ----
  setupChains()
  setupRadioChoice() // the radio's song button (client-only)
  setupTrapProgress() // step chime, coloured trail to the next prop, the shared step toast

  // ---- Alley dumpster: a solid invisible box for its body (the mesh's thin walls don't hold you reliably) ----
  // The body is x ±6, z ±8 round the bin's origin, rim at 5.6 m (the open lid behind it, z 8-9.8, is mesh only);
  // parented so it follows the bin in the editor. A thrown player lands on the garbage (./trap.ts TRAP_LANDS).
  const bin = find('Alley Bin')
  if (bin) {
    const box = engine.addEntity()
    Transform.create(box, {
      parent: bin,
      position: Vector3.create(0, DUMPSTER_FLOOR / 2, 0),
      scale: Vector3.create(12.0, DUMPSTER_FLOOR, 16.0)
    })
    MeshCollider.setBox(box)
  }

  // ---- Mouse holes: each leads into a nook with pipes to other holes (./burrows.ts) ----
  setupBurrows()

  // ---- Mousetrap launch pads: one launch per step onto the pad ----
  const padArmed: Record<string, boolean> = {}
  // The visible trap ("Mousetrap Model N" for "Mousetrap Launch N") snaps: flattened, springing back. One plain tween
  // that ends at rest, so it can't be left squashed.
  const padScale = new Map<string, Vector3>()
  const snapPad = (padName: string, at: Vector3) => {
    sfx('knob_click', at, PAD_SOUNDS.snap)
    sfx('throw_whoosh', at, PAD_SOUNDS.whoosh)
    const model = find(padName.replace('Launch', 'Model'))
    if (!model) return
    let base = padScale.get(padName)
    if (!base) {
      base = Vector3.clone(Transform.get(model).scale)
      padScale.set(padName, base)
    }
    Tween.createOrReplace(model, {
      mode: Tween.Mode.Scale({ start: Vector3.create(base.x * 1.05, base.y * PAD_SNAP.squash, base.z * 1.05), end: base }),
      duration: PAD_SNAP.seconds * 1000,
      easingFunction: EasingFunction.EF_EASEOUTELASTIC
    })
  }
  engine.addSystem(() => {
    const p = playerPos()
    if (!p) return
    for (const pad of PADS) {
      const e = find(pad.name)
      if (!e) continue
      const { position: c, scale: s } = Transform.get(e)
      const on =
        Math.abs(p.x - c.x) < s.x / 2 && Math.abs(p.z - c.z) < s.z / 2 && p.y < c.y + s.y / 2 + 0.6
      if (on && padArmed[pad.name] !== false && !liftHeld()) {
        // (not while a catch holds you: a grab on the pad would otherwise fling you out from under the bucket)
        padArmed[pad.name] = false
        Physics.applyImpulseToPlayer(pad.direction, pad.strength)
        log(`launch: ${pad.name} strength ${pad.strength}`)
        snapPad(pad.name, c)
      } else if (!on) {
        padArmed[pad.name] = true
      }
    }
  })

  // ---- Steam updrafts: the lift, the steam that marks them, their particle budget: ./updraft.ts ----
  // ('Steam Column' over the stockpot; 'Steam Dishwasher', the hidden lift inside the dishwasher)
  setupUpdrafts()

  // ---- Towel climbs: ladder style, W up / S down / jump off, pull over at the top (./towels.ts) ----
  setupTowels()
  setupTowelEmote() // the climb / hang clips, driven by the climb state
  setupCrouch() // Ctrl (PC) / toggle button (mobile): crouch idle + sneak clips, slower, lower to the chef's eye
  setupCarried() // props carried by hand (the sink plug): the copy on the carrier's head, and the local player's arms
  setupRoof() // roof easter egg: the scene-edge fence, the Mecha Pigeon, the vent peek, the diary and the ROOF RAT flag
}
