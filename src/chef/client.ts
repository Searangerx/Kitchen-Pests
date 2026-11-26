// Chef on each player's client. The server (./server.ts) decides what he does; this file
//  - draws the stand-in chef and smooths his synced pose,
//  - shows his sight cone on the floor and his line over his head,
//  - works out whether HE CAN SEE ME (cone + a ray for cover) and reports it to the server,
//  - shows the grab-and-throw when he catches someone, on every screen: he slams an upturned bucket (../trap.ts)
//    over them, carries it on his palm, throws it out of the dish-pit window onto the alley bin, and it tips off to
//    show them sitting there. Under the bucket nobody is carried: the caught player stays put, hidden, and is moved
//    onto the bin while the bucket covers it.

import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  GltfContainer,
  Animator,
  MeshCollider,
  AvatarModifierArea,
  AvatarModifierType,
  PlayerIdentityData,
  VirtualCamera,
  MainCamera,
  Material,
  MaterialTransparencyMode,
  TextShape,
  VisibilityComponent,
  Billboard,
  BillboardMode,
  raycastSystem,
  RaycastQueryType,
  ColliderLayer,
  Tween,
  EasingFunction,
  GltfContainerLoadingState,
  LoadingState
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color4, Color3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { movePlayerTo } from '~system/RestrictedActions'
import { ChefPose, ChefState, CHEF, CHEF_LOOP, GRAB, GRAB_STRETCH, grabFor, room, angleDiff, TOSS_SPOT, furyOf, sightHalfAngleAt } from './shared'
import { nookAt } from '../burrows'
import { intro } from '../intro'
import { carriedFor, BONE_PROPS } from './carry'
import type { BoneProp } from './carry'
import { MOP } from '../chains/flood'
import { FUME_LINES, GIVE_UP_SAYS } from './brain'
import { CHEF_VOICE } from './voice-lines'
import { talkStates, playBody, setBodySpeed, showMouth } from './mouth'
import { holdStill } from '../updraft'
import { crouchHeadDrop } from '../crouch'
import { freeze as holdFreeze, unfreeze as dropFreeze } from '../freeze'
import {
  makeTrap, TRAP_HEIGHT, trapTumble, removeTrap, Trap, smoothstep, lob, lobSeconds,
  THROW_LOFT, THROW_SPEED, THROW_FLIPS, TRAP_LANDS, FALL_TO, FALL_LOFT, FALL_SECONDS,
  trapGrab, trapCarried, trapWindup, THROW_RELEASE_AT, CARRY_PALM
} from '../trap'
import type { Palm } from '../trap'

// ---- Tunables (client only) ----
const REPORT_EVERY = 0.25 // seconds between reports/raycasts
const COVER_SLACK = 1.2 // a hit this close to you (or nearer) doesn't count as cover
const AFTER_THROW_GRACE = 3 // seconds after landing before he can see you again
const CONE_TEXTURE = 'assets/Models/kitchen/sight_cone.png'
const CONE_FLIP = false // if the cone points backwards in-world, set true
// Chef model and its clips (art/chef/build_mouse_chef.py)
const CHEF_MODEL = 'assets/Models/chef/chef_mouse.glb'
const CHEF_MODEL_SCALE = 29 // 0.98 m in the file (hat included) -> ~28 m, the placeholder's height
const CLIPS = [
  'Idle', 'Walk', 'Run', 'Reach', 'Throw', 'Slip', 'Taste', 'Burn', 'ReachUp', 'Bonked', 'Surrender',
  'Notice', 'LookAround', 'CarryWalk', 'Gloat', 'Stir', 'GrabFloor', 'GrabTable',
  // 30 more (48 in all); the mop rides its own bone, prop_mop (BONE_PROPS in ./carry.ts)
  'Mop', 'MopWalk', 'GrabMop', 'StowMop', 'TurnKnob', 'TightenLid', 'Grind', 'ReadEmpty', 'ReadTicket', 'PushBack',
  'HookBack', 'HangMitts', 'Search', 'OvenGrab', 'TakeTray', 'PutOnMitts', 'Sneeze', 'RubEyes', 'Shiver', 'BangDoor',
  'ShoulderDoor', 'PlaceWedge', 'PullSponge', 'FishMitts', 'PickStack', 'SetDown', 'CarryStack', 'ScoopFlour', 'Refill', 'Fume',
  // 2026-11-24: the smarter chef's reaches (./brain.ts STRETCH, REACH_IN)
  'GrabStretch', 'ReachInFloor', 'ReachInTable'
]
// Clips the code may name (ChefState.anim) before the model has them: played as the nearest clip it does have.
// Empty: the model has every name the errands, chains and lures send. Add a line here
// (name: clip it has) for a new anim name until its clip is made.
const CLIP_FALLBACK: Record<string, string> = {}
const clipFor = (name: string) => (CLIPS.includes(name) ? name : CLIP_FALLBACK[name] ?? 'Idle')
const LOOPING = ['Idle', 'Walk', 'Run', 'LookAround', 'CarryWalk', 'Gloat', 'Stir', 'Mop', 'MopWalk', 'Shiver', 'BangDoor', 'CarryStack', 'RubEyes']
// Walking clips with Walk's stride: played at speed / WALK_METRES_PER_SECOND so his feet don't skate
const STRIDE_CLIPS = ['CarryWalk', 'CarryStack', 'MopWalk']
// Fuming at a player he can't reach (./brain.ts): his line changes to one of these; standing, he plays Fume (2.13 s)
const FUME_SAYS = [...FUME_LINES, GIVE_UP_SAYS]
const FUME_SECONDS = 2.2
// Stops on his loop where he mixes a bowl while he stands there (the bowl and spoon are part of his model).
const STIR_STOPS = CHEF_LOOP.filter((w) => w.label === 'range' || w.label === 'prep table')
const STIR_RADIUS = 3 // metres from the stop
// Ground covered by one full cycle of each locomotion clip at speed 1 (file stride x scale), so feet don't skate.
// The strides are STRIDE in build_mouse_chef.py.
const WALK_METRES_PER_SECOND = (4 * 0.075 * CHEF_MODEL_SCALE) / 1.0 // Walk: 24 frames
const RUN_METRES_PER_SECOND = (4 * 0.065 * CHEF_MODEL_SCALE) / (16 / 24) // Run: 16 frames
const MOVING = 1.5 // m/s: above this he starts walking
// 2026-11-24 playtest ("the chef spazzes out when he walks"): his errand speeds (9-11.7 m/s) sat on the old 9.5 run
// threshold, so the clip flipped Walk/Run with every pose. Now hysteresis on both edges, Run only in a chase or when
// really fast, and each locomotion clip holds at least LOCO_HOLD seconds.
const STOP_BELOW = 0.8 // m/s: walking, he only stops below this
const RUN_ABOVE = 12.5 // m/s: off-chase, runs from here...
const RUN_UNTIL = 11 // ...and keeps running until below this
const LOCO_HOLD = 0.3
// metres from his feet: his left hand hanging by his hip (ChefState.carrying). 2026-11-24: was (8, 1, 11.5), about
// 0.8 m out, 1.8 m forward and 0.8 m above his rest-pose palm (palm-track.ts frame 0, mirrored), so props floated off it.
const LEFT_HOLD = { side: 7.2, forward: -0.2, height: 10.7 }
// Where his flat right hand is in CarryWalk / CarryStack, in metres from his feet, for what he carries on it (the
// plate stack). build_mouse_chef.py prints it ("PALM right 4.07 forward 6.02 up 17.01"). The bucket trap follows his
// palm frame by frame instead (../trap.ts).
const PALM_HOLD = { side: 4.1, forward: 6.0, height: 17.3 }
const THROW_LOOK = Vector3.create(145, 2, 44)
// Drawing the synced chef smoothly (server poses come every 0.1 s, POSE_EVERY in server.ts)
const GLIDE_SECONDS = 0.2 // each pose is reached over this long: more than the gap (and one late packet), so he never pauses
const SNAP_DISTANCE = 15 // further than this from the new pose: jump (a reset, or I just arrived)
const TURN_RATE = 8 // how quickly he turns to face his new heading (per second)
// The bucket trap (../trap.ts) rides his palm through GrabFloor / GrabTable (GRAB in ./brain.ts), CarryWalk and Throw
// (to THROW_RELEASE_AT), then is lobbed out of the window. Same in the intro (../cinematic.ts).
const BIN_FEET = Vector3.create(136, 7.2, 44) // where the caught player is put (on the garbage), under where it lands
// (the throw itself, and the fall off the bin, are in ../trap.ts: THROW_*, TRAP_LANDS, FALL_*)
const UNCOVER_AFTER = 0.12 // seconds into the fall off the bin before the hidden player shows: it's clear of them
const TRAP_GONE_AFTER = 2.5 // the bucket is cleared away this long after it lands
const HIDE_BOX = Vector3.create(4, 4, 4) // hides the caught avatar under the bucket (every screen)

// ---- The caught player's camera (owner: it was too close, clipped into things, and lurched out of
// the window). Three moves, all eased, never a jump:
//  1. FOLLOW (grab and carry): a wide shot from well back and above the worktops, looking at the bucket with him in
//     frame. It keeps a compass bearing rather than a side of him, so it doesn't swing when he turns a corner, and it
//     looks for a clear line: rays from what it's looking at out to each place it could stand (CL_PHYSICS). A blocked
//     bearing is swapped for a clear one; one that's only partly clear is pulled in to just short of the hit.
//  2. FLYOUT (from the start of his wind-up): one continuous move along a curve from wherever it is, up over his
//     throwing shoulder, out through the middle of the window opening after the bucket and round into the alley, where
//     it watches the bucket hit the bin and tip off.
//  3. HOME: pushes in to just behind the player on the bin, where their own camera is about to be, and hands over.
const CAM_FOV = 55
const FOLLOW = {
  distance: 30, // metres from him, flat
  height: 23, // above the 14.4 m worktops; he's ~28 m tall
  minDistance: 14, // a bearing with less clear room than this is a last resort
  bearings: [40, -40, 105, -105, 160, -160], // degrees from his heading where it may stand (+ is his right: the bucket side), best first
  behind: 125, // once the kept bearing is this far round from his heading we're looking at his back: pick again
  chestHeight: 18,
  chestWeight: 0.35, // looks at a point this far from the bucket toward his chest, so both are in frame
  rayEvery: 0.2, // seconds between rounds of clearance rays
  margin: 2.5, // metres short of whatever a ray hit
  ease: 2.2, // how quickly it settles on where it wants to be (per second)
  lookEase: 6,
  // near the window it gathers behind his throwing shoulder, ready for the fly-out
  readyWithin: 26, // metres from TOSS_SPOT
  ready: Vector3.create(88, 30, 30)
}
// World positions; the dish-pit window is at x 127, y 18-32, z 36-52, and he throws from TOSS_SPOT (108, 44) facing it.
const FLYOUT = {
  path: [
    Vector3.create(113, 31, 39.5), // over his right shoulder (his hat tops out at ~30 m)
    Vector3.create(127, 26.5, 43.5), // through the opening, 5 m clear of its top and 7 m of its sides
    Vector3.create(138, 23, 53), // swinging round outside...
    Vector3.create(141, 20, 63) // ...to the alley, looking back at the bin (the intro's alley shot is from here)
  ],
  seconds: 2.25, // from the start of Throw: it's through the window as the bucket lands (~1.35 s) and settled as it tips off
  lookEase: 9,
  landedLook: Vector3.create(136, 8.5, 43) // the bin, once it has landed
}
const HOME = {
  after: 0.55, // seconds after it lands: they've been uncovered and seen
  seconds: 0.8,
  to: Vector3.create(130.2, 10.4, 44), // just behind them (they face the alley, +x): about where their own camera will be
  look: Vector3.create(136, 8.7, 44)
}
// Polish pass (unseen in-world)
const LINE_HEIGHT = 35 // metres: his line over his head (he's ~28 m tall)
const LINE_FONT_SIZE = 16 // world units (10 = ~1 m letters): ~1.6 m, meant to read from ~40 m (was 6)
const LINE_WRAP_WIDTH = 40 // metres before a long line wraps
// 2026-11-24 UI pass: off. The screen caption (../ui.tsx) shows every line to everyone, and the floating copy drew
// behind the clock. Set true to bring it back.
const SHOW_OVERHEAD_LINE = false
const BUCKET_SHRINK = 0.4 // seconds it shrinks away in the alley before it's cleared
const HELD_GROW = 0.25 // seconds for something he picks up to grow into his hand
const HELD_HOME_GROW = 0.3 // ...and to grow back in at home when he lets go
const MODEL_SHOW_DELAY = 0.4 // seconds after his model loads before it shows (his clip is applied by then: no stray mop)
const MODEL_SHOW_FALLBACK = 10 // seconds: show him anyway if the loading state never says FINISHED
// Flying players (owner: "sometimes he can't grab you while flying"). AIR_GAP: more than this between my
// feet and whatever is under me and I'm flying (gliding, in an updraft, off a mousetrap pad), not just hopping; the
// report says so and the brain swats me out of the air (CHEF.swatHeight). Caught in the air, the bucket comes down
// on the surface under me, and I'm pinned there (PIN_EVERY, PIN_SLACK): freezing my input leaves gravity, updraft
// forces and a launch's momentum acting, which used to carry me out from under the bucket.
const AIR_GAP = 3 // metres (a jump is 1-2)
const GROUND_PROBE = 60 // metres down the ground ray looks
const PIN_EVERY = 0.2 // seconds between checks that the caught player is still where the bucket is
const PIN_SLACK = 0.6 // metres they may drift before they're put back

const MODE_COLOURS: Record<string, Color3> = {
  routine: Color3.create(1, 1, 1),
  notice: Color3.create(1, 0.85, 0.1),
  chase: Color3.create(1, 0.15, 0.1),
  grab: Color3.create(1, 0.15, 0.1),
  carry: Color3.create(1, 0.15, 0.1),
  toss: Color3.create(1, 0.15, 0.1),
  search: Color3.create(1, 0.55, 0.1),
  lure: Color3.create(1, 0.9, 0.55), // hurrying over to a lure (../chains/lures.ts)
  carrystack: Color3.create(0.6, 0.6, 0.6), // blind behind the plates: he isn't looking (the cone dims)
  // 2026-11-24 (./brain.ts): looking over his shoulder, turning to a noise, reaching into a hole, waiting by it
  glance: Color3.create(1, 0.85, 0.1),
  heard: Color3.create(1, 0.85, 0.1),
  reachin: Color3.create(1, 0.15, 0.1),
  yank: Color3.create(1, 0.15, 0.1),
  stakeout: Color3.create(1, 0.55, 0.1),
  slip: Color3.create(0.3, 0.8, 1),
  burn: Color3.create(0.3, 0.8, 1),
  bonked: Color3.create(0.3, 0.8, 1),
  frozen: Color3.create(0.3, 0.8, 1),
  scald: Color3.create(0.3, 0.8, 1),
  sneeze: Color3.create(0.6, 0.6, 0.6), // eyes shut: not looking
  blinded: Color3.create(0.6, 0.6, 0.6)
}
// In the walk-in (../chains/walkin.ts): his model, cone, collider and whatever he holds are hidden; his line still
// shows over the doorway ("HEY! Who shut the DOOR?!").
const HIDDEN_MODES = ['inside', 'away', 'gone'] // away: between fights (the lobby), parked out of sight; gone: stormed out (the win)
// Modes in which the player he's after (ChefState.target) keeps reporting where they are, seen or not
const HUNTED_MODES = ['notice', 'chase', 'grab', 'carry', 'toss', 'search', 'reachin', 'yank', 'stakeout']

let clock = 0
const log = (msg: string) => console.log(`[CLIENT chef ${clock.toFixed(1)}s] ${msg}`)

// ---- Small timer helper ----
const timers: { t: number; done: () => void }[] = []
const wait = (seconds: number) => new Promise<void>((resolve) => timers.push({ t: seconds, done: resolve }))

function forwardOf(yaw: number) {
  const r = (yaw * Math.PI) / 180
  return Vector3.create(Math.sin(r), 0, Math.cos(r))
}

export function setupChefClient() {
  engine.addSystem((dt) => {
    clock += dt
    for (let i = timers.length - 1; i >= 0; i--) {
      timers[i].t -= dt
      if (timers[i].t <= 0) {
        const done = timers[i].done
        timers.splice(i, 1)
        done()
      }
    }
  })

  // ---- The chef, drawn locally from the synced pose ----
  // The Mouse Chef (Auto-Rig Pro), built by art/chef/build_mouse_chef.py. 0.98 m tall in the file, scaled up to
  // ~28 m. Its clips are in place; this file moves and turns him and picks the clip.
  const body = engine.addEntity()
  Transform.create(body, { position: Vector3.create(14, 0, 14) })
  const model = engine.addEntity()
  Transform.create(model, { parent: body, scale: Vector3.create(CHEF_MODEL_SCALE, CHEF_MODEL_SCALE, CHEF_MODEL_SCALE) })
  // Skinned meshes don't move their colliders with the animation, so the model itself has none.
  GltfContainer.create(model, { src: CHEF_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  VisibilityComponent.create(model, { visible: false }) // hidden until loaded and posed (MODEL_SHOW_DELAY): no stray rest-pose mop
  Animator.create(model, {
    states: [
      ...CLIPS.map((clip) => ({
        clip,
        playing: clip === 'Idle',
        loop: LOOPING.includes(clip),
        speed: 1,
        shouldReset: !LOOPING.includes(clip)
      })),
      ...talkStates(CLIPS, LOOPING, 'Idle') // lip sync (./mouth.ts): each clip's mouth-open twin, weighted every frame below
    ]
  })
  // Invisible box you bump into (torso and head; his arms swing free).
  const blocker = engine.addEntity()
  Transform.create(blocker, { parent: body, position: Vector3.create(0, 14, 0), scale: Vector3.create(11, 28, 9) })
  MeshCollider.setBox(blocker)

  // Pick his clip from what the server says he's doing and how fast he's actually moving here.
  let clipNow = 'Idle'
  let clipSince = 0 // clock when clipNow started (BONE_PROPS timings)
  let fumeUntil = -1 // he's fuming at someone (FUME_SAYS) until then
  let grabClip = 'GrabFloor' // the grab clip for how high the caught player is (startCarry picks it)
  const LOCO = ['Idle', 'Walk', 'Run']
  // walking keeps on until he's really stopped; standing starts walking above MOVING
  const moving = (speed: number) => (clipNow === 'Walk' || clipNow === 'Run' || clipNow === 'MopWalk' ? speed > STOP_BELOW : speed > MOVING)
  const animate = (mode: string, anim: string, speed: number, at: Vector3, carrying: string) => {
    let clip = 'Idle'
    let rate = 1
    if (anim) clip = clipFor(anim)
    else if (mode === 'grab') clip = grabClip
    else if (mode === 'notice') clip = 'Notice'
    else if (mode === 'gloat') clip = 'Gloat'
    else if (mode === 'carry') clip = 'CarryWalk'
    else if (mode === 'toss') clip = 'Throw'
    else if (mode === 'slip') clip = 'Slip'
    else if (mode === 'taste') clip = 'Taste'
    else if (mode === 'burn') clip = 'Burn'
    else if (mode === 'reachup') clip = 'ReachUp'
    else if (mode === 'bonked') clip = 'Bonked'
    // (these modes always come with their anim; the clip if one ever doesn't)
    else if (mode === 'sneeze') clip = 'Sneeze'
    else if (mode === 'blinded') clip = 'RubEyes'
    else if (mode === 'frozen') clip = 'Shiver'
    else if (mode === 'scald') clip = 'OvenGrab'
    else if (mode === 'season') clip = 'Grind'
    // carrying his mop (not in a chase): always a mop clip, so the mop on his bone stays the one shown (standing: held)
    else if (carrying === MOP && mode !== 'chase') clip = 'MopWalk' // (any speed: Run would drop the mop off his bone)
    else if (clock < fumeUntil && !moving(speed) && (mode === 'routine' || mode === 'search')) clip = 'Fume'
    else if (moving(speed)) {
      const fast = clipNow === 'Run' ? speed > RUN_UNTIL : speed > RUN_ABOVE
      const running = mode === 'chase' || fast
      if (carrying === MOP && !running) clip = 'MopWalk' // the mop over his shoulder
      else {
        clip = running ? 'Run' : 'Walk'
        rate = speed / (running ? RUN_METRES_PER_SECOND : WALK_METRES_PER_SECOND)
      }
    } else if (mode === 'search') clip = 'LookAround'
    else if (mode === 'routine' && STIR_STOPS.some((w) => Math.hypot(w.x - at.x, w.z - at.z) < STIR_RADIUS)) clip = 'Stir'
    clip = clipFor(clip)
    // locomotion only: don't swap Idle / Walk / Run again within LOCO_HOLD of the last swap
    if (clip !== clipNow && LOCO.includes(clip) && LOCO.includes(clipNow) && clock - clipSince < LOCO_HOLD) clip = clipNow
    if (STRIDE_CLIPS.includes(clip)) rate = clip === 'MopWalk' && !anim && speed <= MOVING ? 0 : Math.max(0.3, speed / WALK_METRES_PER_SECOND)
    if (clip !== clipNow) {
      clipNow = clip
      clipSince = clock
      playBody(model, clip, !LOOPING.includes(clip)) // keeps his mouth states playing
    }
    if (LOOPING.includes(clip)) {
      // read-only first: the mutable resends every state, so take it only when the speed really changes
      const now = Animator.getOrNull(model)?.states.find((s) => s.clip === clip)
      if (now && Math.abs((now.speed ?? 1) - rate) > 0.05) {
        setBodySpeed(model, clip, rate) // and its talking twin, so the two stay in step
      }
    }
  }

  // Sight cone on the floor, matching what the perception check uses.
  const coneLength = CHEF.sightRange
  const coneWidthAt = (halfAngle: number) => 2 * coneLength * Math.tan((halfAngle * Math.PI) / 180)
  const coneWidth = coneWidthAt(CHEF.sightHalfAngle)
  let shownHalfAngle = CHEF.sightHalfAngle // widens as he gets angrier (./brain.ts FURY)
  const cone = engine.addEntity()
  Transform.create(cone, {
    parent: body,
    position: Vector3.create(0, 0.12, coneLength / 2),
    rotation: Quaternion.fromEulerDegrees(90, CONE_FLIP ? 180 : 0, 0),
    scale: Vector3.create(coneWidth, coneLength, 1)
  })
  MeshRenderer.setPlane(cone)
  const tintCone = (c: Color3, alpha: number) =>
    Material.setPbrMaterial(cone, {
      texture: Material.Texture.Common({ src: CONE_TEXTURE }),
      alphaTexture: Material.Texture.Common({ src: CONE_TEXTURE }),
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      albedoColor: Color4.create(c.r, c.g, c.b, alpha),
      emissiveColor: c,
      emissiveIntensity: 0.6,
      castShadows: false
    })
  tintCone(MODE_COLOURS.routine, 0.35)

  // His line, over his head.
  const label = engine.addEntity()
  Transform.create(label, { parent: body, position: Vector3.create(0, LINE_HEIGHT, 0) })
  TextShape.create(label, {
    text: '',
    fontSize: LINE_FONT_SIZE,
    textColor: Color4.White(),
    outlineWidth: 0.2,
    outlineColor: Color4.Black(),
    textWrapping: true,
    width: LINE_WRAP_WIDTH
  })
  Billboard.create(label, { billboardMode: BillboardMode.BM_ALL }) // faces you when you look up at him from the floor

  // His eye, for the cover ray. Sits just in front of his face so the ray doesn't start inside his head.
  const eye = engine.addEntity()
  Transform.create(eye, { position: Vector3.create(14, CHEF.eyeHeight, 18) })

  // ---- Who am I ----
  let me = ''
  const myAddress = () => {
    if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
    return me
  }

  // What he carries (ChefState.carrying, drawn as ./carry.ts says): a Creator Hub piece moved into his hand and put
  // back where it was when he's done with it, or a copy of its model when the piece's own chain draws the piece.
  const homes = new Map<Entity, { position: Vector3; rotation: Quaternion; scale: Vector3 }>()
  let heldSince = 0 // clock when the piece in his hand appeared there
  let heldScale = Vector3.One()
  const copyScale = new Map<Entity, Vector3>() // a copy's normal scale (its source piece's)
  const boneShown = new Map<string, boolean>() // BONE_PROPS piece -> the visibility we last gave it
  const bonePieces = new Map<string, Entity>()
  const copies = new Map<string, Entity>()
  let inHand: Entity | null = null
  let inHandCopy = false
  let holdAt = LEFT_HOLD
  let heldGrip: { out: number; down: number; yaw: number } | null = null
  let heldName = ''
  const putBack = (e: Entity) => {
    const home = homes.get(e)
    if (home) {
      const t = Transform.getMutable(e)
      t.position = home.position
      t.rotation = home.rotation
      // grows back in where it lives instead of popping there
      Tween.createOrReplace(e, { mode: Tween.Mode.Scale({ start: Vector3.scale(home.scale, 0.01), end: home.scale }), duration: HELD_HOME_GROW * 1000, easingFunction: EasingFunction.EF_EASEOUTBACK })
    }
    VisibilityComponent.createOrReplace(e, { visible: true })
  }
  const copyOf = (piece: string) => {
    let c = copies.get(piece)
    if (c) return c
    const src = engine.getEntityOrNullByName(piece)
    const g = src ? GltfContainer.getOrNull(src) : null
    if (!g) return null
    c = engine.addEntity()
    Transform.create(c, { position: Vector3.create(0, -50, 0) })
    GltfContainer.create(c, { src: g.src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    VisibilityComponent.create(c, { visible: false })
    if (src) copyScale.set(c, Vector3.clone(Transform.get(src).scale))
    copies.set(piece, c)
    return c
  }
  const hold = (name: string) => {
    if (name === heldName) return
    if (inHand) {
      if (inHandCopy) VisibilityComponent.createOrReplace(inHand, { visible: false })
      else putBack(inHand)
    }
    heldName = name
    boneShown.clear() // putting a piece back or taking it shows it: the bone props are redone below
    const how = carriedFor(name)
    inHandCopy = !!how?.copy
    holdAt = how?.hold === 'palm' ? PALM_HOLD : LEFT_HOLD
    heldGrip = how?.grip ?? null
    inHand = how ? (how.copy ? copyOf(how.piece) : engine.getEntityOrNullByName(how.piece)) : null
    if (name && !inHand) log(`can't find "${how?.piece ?? name}" to carry`)
    if (inHand && !inHandCopy && !homes.has(inHand)) {
      const t = Transform.get(inHand)
      homes.set(inHand, { position: Vector3.clone(t.position), rotation: t.rotation, scale: Vector3.clone(t.scale) })
    }
    if (inHand) {
      Tween.deleteFrom(inHand) // (a grow-in at home may still be running)
      heldScale = (inHandCopy ? copyScale.get(inHand) : homes.get(inHand)?.scale) ?? Vector3.One()
      heldSince = clock
    }
    if (inHand) VisibilityComponent.createOrReplace(inHand, { visible: !intro.active && shownChef !== false })
  }

  // ---- Follow the synced chef ----
  let chefEntity: Entity | null = null
  let shownYaw = 0
  let shownMode = ''
  let shownSpeed = 0
  let shownSays = ''
  let shownChef: boolean | null = null
  let shownCone: boolean | null = null
  let shownLabel: boolean | null = null
  let glideFrom = Vector3.Zero()
  let glideTo = Vector3.create(NaN, 0, NaN)
  let glideT = 0
  let modelShownAt = -1 // clock when his model may show (loaded + MODEL_SHOW_DELAY)
  let lastGrabId = -1
  let throwing = false
  let graceLeft = 0
  let yanking = false // being pulled out of a mouse hole (mode 'yank')

  engine.addSystem((dt) => {
    if (!chefEntity) {
      for (const [e] of engine.getEntitiesWith(ChefPose, ChefState)) {
        chefEntity = e
        lastGrabId = ChefState.get(e).grabId // don't replay a grab that happened before I arrived
        const p = ChefPose.get(e)
        Transform.getMutable(body).position = Vector3.create(p.x, 0, p.z)
        shownYaw = p.yaw
        log('got the chef from the server')
      }
      if (!chefEntity) return
    }
    const pose = ChefPose.getOrNull(chefEntity)
    const st = ChefState.getOrNull(chefEntity)
    if (!pose || !st) return

    // Follow the ~10 Hz server pose at a steady speed: each new pose starts a straight glide from where he's drawn
    // now to it, a little longer than the gap between poses, so he never stops and lurches between updates (an
    // exponential catch-up moved him in 10 Hz pulses, and anything in his hand pulsed with him).
    const t = Transform.getMutable(body)
    if (pose.x !== glideTo.x || pose.z !== glideTo.z) {
      if (Math.hypot(pose.x - t.position.x, pose.z - t.position.z) > SNAP_DISTANCE) t.position = Vector3.create(pose.x, 0, pose.z)
      glideFrom = Vector3.clone(t.position)
      glideTo = Vector3.create(pose.x, 0, pose.z)
      glideT = 0
    }
    glideT += dt
    const before = t.position
    t.position = Vector3.lerp(glideFrom, glideTo, Math.min(1, glideT / GLIDE_SECONDS))
    if (dt > 0) {
      const v = Math.hypot(t.position.x - before.x, t.position.z - before.z) / dt
      shownSpeed += (v - shownSpeed) * Math.min(1, dt * 2) // slower easing: less Walk/Run flicker (2026-11-24)
    }
    // someone caught? everyone sees the bucket trap, once per grab (before animating, so his grab clip fits them)
    if (st.grabId !== lastGrabId) {
      lastGrabId = st.grabId
      if (st.mode === 'grab' && st.target) startCarry(st.target, st.anim, st.grabSpot)
    }
    // dragged out of a mouse hole (./brain.ts REACH_IN): my own client pulls me out to where the bucket comes down
    const yanked = st.mode === 'yank' && st.target === myAddress() && !!st.grabSpot
    if (yanked && !yanking) {
      yanking = true
      const [x, y, z] = st.grabSpot.split(',').map(Number)
      freeze()
      movePlayerTo({ newRelativePosition: Vector3.create(x, y, z), cameraTarget: Vector3.create(t.position.x, 18, t.position.z) }).catch((e) =>
        log(`pulled out of the hole: move failed: ${e}`)
      )
      log('his paw caught me in the hole: pulled out')
    } else if (!yanked && yanking) {
      yanking = false
      if (!carry) unfreeze() // the bucket's catch holds the freeze from here; anything else lets go
    }
    // his cone widens as he gets angrier
    const half = sightHalfAngleAt(furyOf(st))
    if (Math.abs(half - shownHalfAngle) > 0.2) {
      shownHalfAngle = half
      Transform.getMutable(cone).scale = Vector3.create(coneWidthAt(half), coneLength, 1)
    }
    animate(st.mode, st.anim, shownSpeed, t.position, st.carrying)
    // turns ease round rather than snapping at each corner of his route
    shownYaw += angleDiff(shownYaw, pose.yaw) * Math.min(1, dt * TURN_RATE)
    t.rotation = Quaternion.fromEulerDegrees(0, shownYaw, 0)

    const fwd = forwardOf(shownYaw)
    Transform.getMutable(eye).position = Vector3.create(t.position.x + fwd.x * 5, CHEF.eyeHeight, t.position.z + fwd.z * 5)

    // Props on his own bone (the mop, BONE_PROPS): in their clips the bone shows it, so the scene piece is hidden and
    // not held; picking it up it stays home until the bone shows it, and once stowed it's home again. In his other
    // clips while he has it (a chase, TurnKnob...) it's held as CARRIED says. From the state alone: late joiners too.
    let carrying = st.carrying
    const boneWhere: [BoneProp, boolean][] = [] // pieces not in his hand: shown (at home) or hidden (on the bone)
    for (const bp of BONE_PROPS) {
      const since = clock - clipSince
      let where: 'bone' | 'home' | 'hand'
      if (clipNow === bp.grab.clip) where = since >= bp.grab.shownFrom ? 'bone' : 'home'
      else if (clipNow === bp.stow.clip) where = since < bp.stow.shownUntil ? 'bone' : 'home'
      else if (st.carrying !== bp.carry) where = 'home'
      else where = bp.clips.includes(clipNow) ? 'bone' : 'hand'
      if (where === 'hand') continue
      if (carrying === bp.carry) carrying = ''
      boneWhere.push([bp, where === 'home'])
    }
    hold(carrying)
    for (const [bp, shown] of boneWhere) {
      if (boneShown.get(bp.piece) === shown) continue
      let e = bonePieces.get(bp.piece)
      if (e === undefined) {
        e = engine.getEntityOrNullByName(bp.piece) ?? undefined
        if (e === undefined) continue
        bonePieces.set(bp.piece, e)
      }
      VisibilityComponent.createOrReplace(e, { visible: shown })
      boneShown.set(bp.piece, shown)
    }
    if (inHand) {
      // LEFT_HOLD's side is to his left, PALM_HOLD's to his right
      const right = Vector3.create(fwd.z, 0, -fwd.x)
      const left = holdAt === LEFT_HOLD
      const out = heldGrip ? heldGrip.out : 0 // the grip is in his hand, the origin further out
      const side = left ? -(LEFT_HOLD.side + out) : holdAt.side + out
      const ht = Transform.getMutable(inHand)
      ht.position = Vector3.create(
        t.position.x + right.x * side + fwd.x * holdAt.forward,
        holdAt.height - (heldGrip?.down ?? 0),
        t.position.z + right.z * side + fwd.z * holdAt.forward
      )
      ht.rotation = heldGrip ? Quaternion.multiply(t.rotation, Quaternion.fromEulerDegrees(0, left ? heldGrip.yaw : -heldGrip.yaw, 0)) : t.rotation
      // it grows into his hand rather than popping there (written with the position, so no tween fights it)
      const g = (clock - heldSince) / HELD_GROW
      if (g < 1.2) ht.scale = Vector3.scale(heldScale, Math.max(0.01, Math.min(1, smoothstep(Math.min(1, g)))))
    }

    if (st.mode !== shownMode) {
      shownMode = st.mode
      const c = MODE_COLOURS[st.mode] ?? MODE_COLOURS.routine
      tintCone(c, st.mode === 'routine' ? 0.35 : 0.6)
      TextShape.getMutable(label).textColor = Color4.create(c.r, c.g, c.b, 1)
    }
    // Hidden on my screen while my intro plays (it has its own stand-in chef); the cone also goes once the
    // fight is over (he's not looking for anyone any more). Inside the walk-in only his line shows.
    const showLabel = !intro.active
    const loading = GltfContainerLoadingState.getOrNull(model)?.currentState
    if (modelShownAt < 0 && (loading === LoadingState.FINISHED || loading === LoadingState.FINISHED_WITH_ERROR || clock > MODEL_SHOW_FALLBACK))
      modelShownAt = clock + MODEL_SHOW_DELAY
    const showChef = showLabel && !HIDDEN_MODES.includes(st.mode) && modelShownAt >= 0 && clock >= modelShownAt
    const showCone = showChef && st.phase !== 'won' && st.phase !== 'lost'
    if (showChef !== shownChef || showCone !== shownCone || showLabel !== shownLabel) {
      if (showChef !== shownChef) {
        if (showChef) MeshCollider.setBox(blocker)
        else MeshCollider.deleteFrom(blocker) // nothing to bump into in the doorway while he's "inside"
      }
      shownChef = showChef
      shownCone = showCone
      shownLabel = showLabel
      VisibilityComponent.createOrReplace(model, { visible: showChef })
      VisibilityComponent.createOrReplace(label, { visible: showLabel && SHOW_OVERHEAD_LINE })
      VisibilityComponent.createOrReplace(cone, { visible: showCone })
      if (inHand) VisibilityComponent.createOrReplace(inHand, { visible: showChef }) // in his hand
    }
    showMouth(model) // lip sync with the voice ../sfx.ts is playing
    if (st.says !== shownSays) {
      shownSays = st.says
      TextShape.getMutable(label).text = CHEF_VOICE[st.says]?.text ?? st.says // voiced lines show what he says (../sfx.ts plays it)
      if (FUME_SAYS.includes(st.says)) fumeUntil = clock + FUME_SECONDS
    }

    if (carry) updateCarry(dt, st.mode)

  })

  // ---- What's under a point: the highest solid surface below it (not his own body box), via a ray straight down ----
  const groundBelow = (probe: Entity, at: Vector3, done: (y: number | null) => void) => {
    const from = Vector3.create(at.x, at.y + 0.3, at.z)
    if (Transform.has(probe)) Transform.getMutable(probe).position = from
    else Transform.create(probe, { position: from })
    raycastSystem.registerGlobalDirectionRaycast(
      { entity: probe, opts: { direction: Vector3.Down(), maxDistance: GROUND_PROBE, queryType: RaycastQueryType.RQT_QUERY_ALL, collisionMask: ColliderLayer.CL_PHYSICS, continuous: false } },
      (result) => {
        raycastSystem.removeRaycasterEntity(probe)
        let best: number | null = null
        for (const h of result.hits) {
          if (h.entityId === blocker || !h.position) continue
          if (best === null || h.position.y > best) best = h.position.y
        }
        done(best)
      }
    )
  }

  // ---- Can he see me? ----
  let reportTimer = 0
  let visible = false
  const feetProbe = engine.addEntity()
  let airborne = false // more than AIR_GAP above whatever is under me, at the last ground ray
  engine.addSystem((dt) => {
    graceLeft -= dt
    reportTimer += dt
    if (reportTimer < REPORT_EVERY || !chefEntity) return
    reportTimer = 0
    const pt = Transform.getOrNull(engine.PlayerEntity)
    const st = ChefState.getOrNull(chefEntity)
    if (!pt || !st || !isStateSyncronized()) return

    const p = pt.position
    const head = Vector3.create(p.x, p.y + 1.5 - crouchHeadDrop(), p.z) // crouching ducks lower behind cover (../crouch.ts)
    const eyePos = Transform.get(eye).position
    const toMe = Vector3.subtract(head, eyePos)
    const dist = Vector3.length(toMe)
    const flatAngle = Math.abs(angleDiff(shownYaw, (Math.atan2(toMe.x, toMe.z) * 180) / Math.PI))
    const inCone = dist <= CHEF.sightRange && flatAngle <= sightHalfAngleAt(furyOf(st))
    // he's after me (or looking for me, or reaching into my hole): I keep telling him where I am even unseen
    const hunted = st.target === myAddress() && HUNTED_MODES.includes(st.mode)

    const send = (v: boolean) => {
      visible = v
      const nook = nookAt(p)
      if (v || hunted)
        room.send('report', {
          x: p.x, y: p.y, z: p.z, visible: v, air: airborne,
          crouch: crouchHeadDrop() > 0, hole: nook ? nook.hole : '', deep: nook ? nook.deep : 0
        })
    }
    // am I flying? (for the next report; the ray answers within a frame or two)
    if ((inCone || hunted) && !throwing) {
      const feet = Vector3.clone(p)
      groundBelow(feetProbe, feet, (y) => {
        airborne = feet.y - (y ?? 0) > AIR_GAP // nothing hit: the scene's ground is y 0
      })
    }

    if (!inCone || throwing || graceLeft > 0 || st.phase !== 'fight' || intro.active || HIDDEN_MODES.includes(st.mode)) {
      send(false)
      return
    }
    // In the cone: is anything solid between his eye and my head?
    raycastSystem.registerGlobalTargetRaycast(
      {
        entity: eye,
        opts: {
          target: head,
          maxDistance: dist,
          queryType: RaycastQueryType.RQT_QUERY_ALL,
          collisionMask: ColliderLayer.CL_PHYSICS,
          continuous: false
        }
      },
      (result) => {
        raycastSystem.removeRaycasterEntity(eye)
        const blocked = result.hits.some((h) => (h.length ?? 0) < dist - COVER_SLACK)
        if (blocked !== !visible) log(blocked ? 'hidden' : 'he can see me')
        send(!blocked)
      }
    )
  })

  // ---- Grab-and-throw, on every screen ----
  // The bucket (../trap.ts) does all the moving, so it's smooth everywhere: it's a plain model that goes exactly where
  // it's put. (Carrying a real avatar jittered and rubber-banded; a stand-in model didn't look like the player.) The
  // caught player stays where they were, hidden under it, and is moved onto the bin while it covers the landing spot.
  type Carry = {
    trap: Trap
    mine: boolean
    stage: 'grab' | 'carry' | 'toss' | 'flying' | 'falling'
    t: number // seconds in this stage
    from: Vector3 // where this stage started
    spot: Vector3 // where they were caught (the bucket comes down here)
    flight: number // flying/falling: seconds this lob takes
    hide: Entity // hides their avatar under the bucket
    cam?: CatchCam // mine: my view while I'm caught
    pinIn: number // mine: seconds to the next check that I'm still under the bucket
  }
  let carry: Carry | null = null

  const chefNow = () => {
    const fwd = forwardOf(shownYaw)
    return { c: Transform.get(body).position, fwd, right: Vector3.create(fwd.z, 0, -fwd.x) }
  }
  /** A point held by him, from his feet: side (to his right), forward, height. Moves with his drawn body. */
  const held = (h: Palm) => {
    const { c, fwd, right } = chefNow()
    return Vector3.create(c.x + fwd.x * h.forward + right.x * h.side, h.height, c.z + fwd.z * h.forward + right.z * h.side)
  }

  /** Where a player is on my screen (their feet). */
  function playerAt(address: string) {
    if (address === myAddress()) return Transform.get(engine.PlayerEntity).position
    for (const [e, id] of engine.getEntitiesWith(PlayerIdentityData, Transform)) {
      if (id.address.toLowerCase() === address) return Transform.get(e).position
    }
    return null
  }

  /** anim: GrabStretch when he leans over for them (else the clip goes by their height). grabSpot: "x,y,z" when the
   *  bucket comes down somewhere set (dragged out of a hole: they may not have arrived on every screen yet). */
  function startCarry(target: string, anim = '', grabSpot = '') {
    if (carry) endCarry()
    const mine = target === myAddress()
    const set = grabSpot ? grabSpot.split(',').map(Number) : null
    const at = set && set.length === 3 && set.every((n) => !isNaN(n)) ? Vector3.create(set[0], set[1], set[2]) : playerAt(target)
    // not loaded here, or somehow far from him: bring it down just in front of his hand
    const near = at && Vector3.distance(Vector3.create(at.x, 0, at.z), Transform.get(body).position) < 25
    const hand = held(CARRY_PALM)
    const spot = near && at ? Vector3.clone(at) : Vector3.create(hand.x, 0, hand.z)
    const stretch = anim === GRAB_STRETCH.clip
    grabClip = stretch ? GRAB_STRETCH.clip : grabFor(spot.y).clip
    const trap = makeTrap(hand, shownYaw)
    Transform.getMutable(trap.root).scale = Vector3.create(0.01, 0.01, 0.01) // grows in under his hand (trapGrab)
    if (intro.active) VisibilityComponent.createOrReplace(trap.model, { visible: false })
    const hide = engine.addEntity()
    Transform.create(hide, { position: Vector3.create(spot.x, spot.y + HIDE_BOX.y / 2 - 0.2, spot.z) })
    carry = { trap, mine, stage: 'grab', t: 0, from: hand, spot, flight: 0, hide, pinIn: 0.15 } // (the first pin waits for the ground ray)
    log(`caught: ${mine ? 'me' : target.slice(0, 8)}`)
    // caught in the air (or anywhere): the bucket comes down on the surface under them, on every screen. The slam
    // aims at c.spot each frame, so the answer a frame later just moves where it lands.
    const c = carry
    groundBelow(probeFor(c), spot, (y) => {
      if (carry !== c || y === null || y > spot.y + 0.5) return
      if (spot.y - y > 0.3) log(`caught ${(spot.y - y).toFixed(1)} m up: the bucket comes down on the surface below (y ${y.toFixed(1)})`)
      c.spot = Vector3.create(spot.x, y, spot.z)
      if (!stretch) grabClip = grabFor(y).clip
      Transform.getMutable(c.hide).position = Vector3.create(spot.x, y + HIDE_BOX.y / 2 - 0.2, spot.z)
    })
    if (mine) catchMe(carry)
  }
  const probes = new Map<Carry, Entity>()
  const probeFor = (c: Carry) => {
    let e = probes.get(c)
    if (!e) {
      e = engine.addEntity()
      probes.set(c, e)
    }
    return e
  }

  // ---- My view while I'm caught (FOLLOW / FLYOUT / HOME above) ----
  type CatchCam = {
    cam: Entity
    look: Entity
    at: Vector3 // where the camera is (eased)
    aim: Vector3 // what it's looking at (eased)
    bearing: number | null // FOLLOW: compass degrees from him to where it stands (null until the first rays are back)
    rays: Entity[] // one raycaster per FOLLOW.bearings, plus one for the kept bearing
    clear: number[] // metres of clear line found along each, same order
    asked: number[] // the compass bearing each ray was sent along
    rayIn: number
    fly: Vector3[] | null // FLYOUT: the curve, from where the camera was when he wound up
    flyT: number
    home: { from: Vector3; aim: Vector3; t: number } | null
  }

  /** Frozen where I stand; my view pulls back to a wide shot of him and the bucket. */
  function catchMe(c: Carry) {
    throwing = true
    holdStill(true) // no updraft force, no mousetrap launch, while I'm caught (../updraft.ts)
    freeze() // input off, glider closed
    const cam = engine.addEntity()
    const look = engine.addEntity()
    const at = Vector3.clone(Transform.get(engine.CameraEntity).position) // starts as my own view, then eases out
    const aim = Vector3.add(c.spot, Vector3.create(0, 1, 0))
    Transform.create(cam, { position: at, rotation: Quaternion.lookRotation(Vector3.subtract(aim, at)) })
    Transform.create(look, { position: aim })
    VirtualCamera.create(cam, { lookAtEntity: look, fov: CAM_FOV, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam })
    const n = FOLLOW.bearings.length + 1
    c.cam = {
      cam, look, at, aim, bearing: null,
      rays: Array.from({ length: n }, () => engine.addEntity()),
      clear: new Array(n).fill(FOLLOW.distance), asked: new Array(n).fill(0),
      rayIn: 0, fly: null, flyT: 0, home: null
    }
  }

  const compass = (yaw: number) => Vector3.create(Math.sin((yaw * Math.PI) / 180), 0, Math.cos((yaw * Math.PI) / 180))
  /** Where the camera would stand on a compass bearing from him, `distance` out. */
  const standAt = (bearing: number, distance: number) => {
    const { c } = chefNow()
    const d = compass(bearing)
    return Vector3.create(c.x + d.x * distance, FOLLOW.height, c.z + d.z * distance)
  }

  /** FOLLOW: sends this round's clearance rays from what the camera looks at out to each place it could stand. */
  function castFollowRays(k: CatchCam) {
    const dirs = FOLLOW.bearings.map((b) => shownYaw + b)
    dirs.push(k.bearing ?? dirs[0])
    dirs.forEach((bearing, i) => {
      const target = standAt(bearing, FOLLOW.distance)
      const reach = Vector3.distance(k.aim, target)
      const e = k.rays[i]
      if (Transform.has(e)) Transform.getMutable(e).position = Vector3.clone(k.aim)
      else Transform.create(e, { position: Vector3.clone(k.aim) })
      raycastSystem.registerGlobalTargetRaycast(
        { entity: e, opts: { target, maxDistance: reach, queryType: RaycastQueryType.RQT_QUERY_ALL, collisionMask: ColliderLayer.CL_PHYSICS, continuous: false } },
        (result) => {
          raycastSystem.removeRaycasterEntity(e)
          let hit = reach
          for (const h of result.hits) if (h.entityId !== blocker && (h.length ?? reach) < hit) hit = h.length ?? reach
          // as a share of the sight line, so it compares with FOLLOW.distance whatever the camera's height
          k.clear[i] = (hit / reach) * FOLLOW.distance
          k.asked[i] = bearing
        }
      )
    })
  }

  /** FOLLOW: where the camera wants to stand, from the last round of rays. */
  function followSpot(k: CatchCam) {
    const kept = k.rays.length - 1
    const good = FOLLOW.distance - 0.5
    let pick = -1 // a bearing to move to (index into FOLLOW.bearings), or -1 to stay
    if (k.bearing === null) pick = 0
    else {
      const offHeading = Math.abs(angleDiff(shownYaw, k.bearing))
      const blocked = k.clear[kept] < FOLLOW.minDistance
      if (blocked || offHeading > FOLLOW.behind) {
        // first one that's wholly clear, else the clearest; stay put unless that's a real gain
        let best = 0
        for (let i = 0; i < kept; i++) {
          if (k.clear[i] >= good) { best = i; break }
          if (k.clear[i] > k.clear[best]) best = i
        }
        if (offHeading > FOLLOW.behind ? k.clear[best] >= FOLLOW.minDistance : k.clear[best] > k.clear[kept] + 4) pick = best
      }
    }
    let room = k.clear[kept]
    if (pick >= 0) {
      k.bearing = k.asked[pick] || shownYaw + FOLLOW.bearings[pick]
      room = k.clear[pick]
      k.clear[kept] = room
    }
    const distance = Math.max(8, Math.min(FOLLOW.distance, room - FOLLOW.margin))
    const p = standAt(k.bearing ?? shownYaw + FOLLOW.bearings[0], distance)
    // squeezed in close: go up rather than sit in his face
    return Vector3.create(p.x, p.y + Math.max(0, FOLLOW.minDistance - distance) * 0.8, p.z)
  }

  /** A point on the smooth curve through pts (Catmull-Rom), u from 0 to 1 along the whole of it. */
  function along(pts: Vector3[], u: number) {
    const n = pts.length - 1
    const f = Math.min(n - 1e-4, Math.max(0, u * n))
    const i = Math.floor(f)
    const t = f - i
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)]
    const h = (a: number, b: number, c2: number, d: number) =>
      0.5 * (2 * b + (c2 - a) * t + (2 * a - 5 * b + 4 * c2 - d) * t * t + (3 * b - a - 3 * c2 + d) * t * t * t)
    return Vector3.create(h(p0.x, p1.x, p2.x, p3.x), h(p0.y, p1.y, p2.y, p3.y), h(p0.z, p1.z, p2.z, p3.z))
  }

  function updateCatchCam(c: Carry, k: CatchCam, dt: number) {
    const bucket = Transform.get(c.trap.root).position
    const bucketMid = Vector3.create(bucket.x, bucket.y + TRAP_HEIGHT / 2, bucket.z)
    let aim: Vector3
    let aimEase = FOLLOW.lookEase
    if (k.home) {
      // HOME: push in to where my own camera will be, then hand over
      k.home.t += dt
      const u = smoothstep(Math.min(1, k.home.t / HOME.seconds))
      k.at = Vector3.lerp(k.home.from, HOME.to, u)
      k.aim = Vector3.lerp(k.home.aim, HOME.look, u)
      aim = k.aim
    } else if (c.stage === 'grab' || c.stage === 'carry') {
      const { c: feet } = chefNow()
      aim = Vector3.lerp(bucketMid, Vector3.create(feet.x, FOLLOW.chestHeight, feet.z), FOLLOW.chestWeight)
      k.rayIn -= dt
      if (k.rayIn <= 0) {
        k.rayIn = FOLLOW.rayEvery
        castFollowRays(k)
      }
      const nearWindow = Math.hypot(feet.x - TOSS_SPOT.x, feet.z - TOSS_SPOT.z) < FOLLOW.readyWithin
      const want = c.stage === 'carry' && nearWindow ? FOLLOW.ready : followSpot(k)
      k.at = Vector3.lerp(k.at, want, Math.min(1, dt * FOLLOW.ease))
    } else {
      // FLYOUT: one move from wherever it was, over his shoulder, out of the window after the bucket, round to the alley
      if (!k.fly) {
        k.fly = [Vector3.clone(k.at), ...FLYOUT.path]
        k.flyT = 0
      }
      k.flyT += dt
      const u = Math.min(1, k.flyT / FLYOUT.seconds)
      k.at = along(k.fly, 0.5 * u + 0.5 * smoothstep(u)) // eases away and settles, without dawdling at either end
      aim = c.stage === 'falling' ? FLYOUT.landedLook : bucketMid
      aimEase = c.stage === 'falling' ? 4 : FLYOUT.lookEase
      if (c.stage === 'falling' && c.t >= HOME.after) k.home = { from: Vector3.clone(k.at), aim: Vector3.clone(k.aim), t: 0 }
    }
    if (!k.home) k.aim = Vector3.lerp(k.aim, aim, Math.min(1, dt * aimEase))
    const cam = Transform.getMutable(k.cam)
    cam.position = Vector3.clone(k.at)
    cam.rotation = Quaternion.lookRotation(Vector3.subtract(k.aim, k.at)) // aimed by hand too: lookAtEntity was seen ignored on a camera's first shot
    Transform.getMutable(k.look).position = Vector3.clone(k.aim)
    if (k.home && k.home.t >= HOME.seconds) releaseMe(c)
  }

  function updateCarry(dt: number, mode: string) {
    const c = carry
    if (!c) return
    c.t += dt
    const root = Transform.getMutable(c.trap.root)
    if (c.stage === 'grab' || c.stage === 'carry') {
      // grab, then carry: slammed down over them, flicked up onto his palm and held there while he walks
      if (mode === 'toss') {
        c.stage = 'toss'
        c.t = 0
      } else if (mode !== 'grab' && mode !== 'carry') {
        log(`carry ended early (${mode}); letting go`)
        return endCarry()
      } else if (c.stage === 'grab') {
        trapGrab(c.trap, grabClip, c.t, c.spot, shownYaw, held)
        // slammed down: they're hidden from here on
        if (c.t >= GRAB.press && !AvatarModifierArea.has(c.hide)) {
          AvatarModifierArea.create(c.hide, { area: HIDE_BOX, modifiers: [AvatarModifierType.AMT_HIDE_AVATARS], excludeIds: [] })
        }
        if (c.t >= GRAB.lifted) {
          c.stage = 'carry'
          c.t = 0
        }
      } else trapCarried(c.trap, c.t, shownYaw, held)
    }
    if (c.stage === 'toss') {
      // on his palm as it swings back beside his head and shoves, then let go
      trapWindup(c.trap, c.t, shownYaw, held)
      if (c.t >= THROW_RELEASE_AT) {
        c.stage = 'flying'
        c.t = 0
        c.from = Vector3.clone(root.position)
        c.flight = lobSeconds(c.from, TRAP_LANDS, THROW_SPEED)
        // the caught player goes onto the bin now, while it's in the air, so they've arrived on every screen by the
        // time it lands and falls off (they stay hidden there till then)
        Transform.getMutable(c.hide).position = Vector3.create(BIN_FEET.x, BIN_FEET.y + HIDE_BOX.y / 2 - 0.2, BIN_FEET.z)
        if (c.mine) movePlayerTo({ newRelativePosition: BIN_FEET, cameraTarget: THROW_LOOK }).catch((e) => log(`move to the bin failed: ${e}`))
      }
    }
    if (c.stage === 'flying') {
      // a lob out of the window, flipping end over end once, coming down rim-first on the bin
      const u = Math.min(1, c.t / c.flight)
      root.position = lob(c.from, TRAP_LANDS, THROW_LOFT, u)
      trapTumble(c.trap, 360 * THROW_FLIPS * u)
      if (u >= 1) {
        // it hits the lid and falls straight off into the alley, turning over to land mouth-up
        c.stage = 'falling'
        c.t = 0
        c.from = Vector3.clone(TRAP_LANDS)
        c.flight = FALL_SECONDS
        root.rotation = Quaternion.fromEulerDegrees(0, (Math.atan2(FALL_TO.x - TRAP_LANDS.x, FALL_TO.z - TRAP_LANDS.z) * 180) / Math.PI, 0)
      }
    }
    if (c.stage === 'falling') {
      const u = Math.min(1, c.t / c.flight)
      root.position = lob(c.from, FALL_TO, FALL_LOFT, u)
      trapTumble(c.trap, 180 * smoothstep(u))
      if (c.t >= UNCOVER_AFTER && AvatarModifierArea.has(c.hide)) AvatarModifierArea.deleteFrom(c.hide) // there they are
      const k = (TRAP_GONE_AFTER - c.t) / BUCKET_SHRINK // it shrinks away on the alley floor
      if (k < 1) root.scale = Vector3.create(Math.max(0.01, k), Math.max(0.01, k), Math.max(0.01, k))
      if (c.t >= TRAP_GONE_AFTER) return endCarry() // (and my view back, if HOME somehow hasn't handed it over)
    }

    // pinned: frozen input still leaves gravity, a glide, forces and momentum acting, so I'm put back where the bucket
    // is (the spot, then the bin once it's thrown) whenever I've drifted off it
    if (c.mine && c.cam) {
      c.pinIn -= dt
      if (c.pinIn <= 0) {
        c.pinIn = PIN_EVERY
        const at = c.stage === 'flying' || c.stage === 'falling' ? BIN_FEET : c.spot
        const me = Transform.getOrNull(engine.PlayerEntity)?.position
        if (me && Vector3.distance(me, at) > PIN_SLACK) movePlayerTo({ newRelativePosition: at }).catch((e) => log(`pin failed: ${e}`))
      }
    }

    if (c.cam) updateCatchCam(c, c.cam, dt)
  }

  /** My camera and controls back, and the server told I've landed. Safe to call twice. */
  function releaseMe(c: Carry) {
    if (!c.cam) return
    const k = c.cam
    c.cam = undefined
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
    for (const e of k.rays) raycastSystem.removeRaycasterEntity(e)
    // the cameras go a moment later, so the view can blend back first
    wait(1).then(() => {
      for (const e of [k.cam, k.look, ...k.rays]) engine.removeEntity(e)
    })
    unfreeze()
    holdStill(false)
    graceLeft = AFTER_THROW_GRACE
    throwing = false
    room.send('thrown', { ok: true })
  }

  /** The bucket goes. If it's ending early (he stopped carrying), whoever was under it is simply uncovered. */
  function endCarry() {
    const c = carry
    if (!c) return
    carry = null
    removeTrap(c.trap)
    engine.removeEntity(c.hide)
    const probe = probes.get(c)
    if (probe) {
      probes.delete(c)
      raycastSystem.removeRaycasterEntity(probe)
      engine.removeEntity(probe)
    }
    if (c.mine) releaseMe(c)
  }

  const freeze = () => holdFreeze('caught') // ../freeze.ts: other freezes (a pull-over, a burrow) can't undo this one
  const unfreeze = () => dropFreeze('caught')
}
