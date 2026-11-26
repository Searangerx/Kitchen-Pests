# Onboarding cinematic, 5-minute limit and UI: plan

_Status: approved (owner took all four recommendations). Steps 1-6 built; builds and type-checks clean, **not yet played** (the preview's runtime tools didn't answer, so nothing was seen in-world). Step 7 is the owner's playtest._

## Goals (owner)

Within the first few seconds, the intro has to show the player three things:
1. **The room:** where things are.
2. **What getting caught means:** the chef grabs you and throws you out of the window.
3. **The goal:** land N hits on the chef before the clock runs out.

The owner also wants:
- **A real time limit.** You get 5:00 from the end of the cinematic to make the chef give up, or you lose.
- **Better UI**, built with [DUCK](https://github.com/stom66/dcl-ui-component-kit) (`@stom66/dcl-ui-component-kit`, MIT).

## Decisions needed before building

1. **The timer vs the jam rule.** The brief says the fight must be beatable in 5 minutes *onboarding included*. A 5:00 clock that starts after a ~30 s intro breaks that. Recommendation: an intro of about 30 s plus a **4:30 clock**, so the total stays at 5:00. The clock length is one constant either way.
2. **What losing looks like.** Recommendation: the chef gloats ("OUT! And STAY out!"), a camera shot of him holds while a THE CHEF WINS banner shows, then everyone is moved back to the mouse holes and a fresh fight starts after about 10 s.
3. **Skippable intro.** Recommendation: yes. A SKIP button appears after the first shot. Late arrivals and returning players skip it.
4. **The NPC who gets thrown.** Recommendation: a standard avatar NPC (AvatarShape) dressed as a scruffy tiny human, the last one who tried. The guide NPC who lives in the walls stays a separate, later item.

## How it fits the code we have

- **The intro runs on each player's own screen.** Every player sees their own intro whenever they arrive, while the real chef is shared and might be anywhere, mid-fight. So the intro uses a **local stand-in chef**: the same GLB with its own Animator. The real chef is hidden on that player's screen while it plays. The NPC is local too.
- **While the intro plays, the player is frozen** (InputModifier) in their start nook. Their client sends no sight reports, so the real chef can't catch them.
- **The clock lives on the server**, like the hit count:
  - A new client→server message, `ready`, is sent when a player's intro ends or is skipped. The first `ready` starts the fight and the clock. This replaces "the fight starts when someone is present".
  - `ChefState` gets `timeLeft` (whole seconds, written once a second). A new phase, `lost`, joins waiting / fight / won.
  - When time runs out, the server sets `lost` and the chef gloats. After the lose screen, it resets the same way as after a win (`newFight`).
- **Late arrivals** get the intro with SKIP, then join the running clock with whatever time is left. Players who arrive during `won` or `lost` see the ending and wait for the reset.
- **Hits to win stay as they are** (1 player → 3, 2–3 → 4, 4+ → 5). The count is now taken when the clock starts.

## The intro, shot by shot (about 30 s; every number is a first guess)

The letterbox bars stay on the whole time, with a caption line at the bottom. Captions stand in for voice until we have audio.

| # | Shot | Seconds | Caption / chef line |
|---|------|---|---|
| 1 | Wide, high establishing shot over the island; the chef walks his loop | 4 | "The kitchen of Chef ___. You are very, very small." |
| 2 | Slow push along the cooking line to the **range and burner knob**; the knob glows | 4 | Chef: "Nobody touches my SOUP." |
| 3 | **Dry storage racks**, the cans glowing on the top shelf | 3 | (no line, glow only) |
| 4 | **Dish pit and sink tap**, glowing | 3 | Chef: "And keep OFF my sink!" |
| 5 | The NPC tiptoes across the dish-pit floor. The stand-in chef turns: "Hm?" → reach → palm lift → wind-up → the NPC arcs out of the window | 8 | Chef: "HUMANS?! In MY kitchen?!" … "OUT!" |
| 6 | Outside, the NPC lands on the alley bin, then the shot cuts to the player's own nook | 3 | "Get caught, and you're out. Use the mouse holes to get back in." |
| 7 | Goal card over the player's view; the HUD clock appears and starts | 3 | "Make the chef give up: **3 hits** before time runs out." |

- **Camera:** each shot is a VirtualCamera with a timed transition. One small shot runner (a list of `{camera, lookAt, seconds, caption, onStart}`) plays the list, so tuning means editing a table.
- **The NPC's grab and throw:** Tween moves on the NPC that follow the stand-in chef's palm, then an authored arc out of the window. This is the same path the real throw uses (`TOSS_SPOT`, the window opening, the dumpster lid), so what players see in the intro matches what happens to them.
- **The stand-in chef:** he plays the existing clips (Walk, Idle, Reach, Throw) on a scripted path. No server is involved.

## The UI (DUCK)

**Setup:**
- `npm install @stom66/dcl-ui-component-kit`, then `npx @stom66/dcl-ui-component-kit copy-assets`. Postinstall may be blocked on newer npm, so run copy-assets by hand.
- Replace `ReactEcsRenderer.setUiRenderer` with `SetupUiComponentKit({ layers })`.
- **First check:** that it works with our pinned auth-server SDK build. The kit itself pins 7.33.0.
- **Credits** for the itch page: DUCK (MIT), Font Awesome glyphs (OFL 1.1, ship the LICENSE-OFL.txt), icons (CC BY 4.0).
- **Known kit limits:** Font Awesome glyphs need asset bundles in the Unity desktop preview (`start:bundles` / Compress Assets), and only about 35–50 glyphs per font. Use icon atlases if we need many icons.

**Layers:**
1. **Top HUD:** the clock in mm:ss, with Pulse under 60 s and Flash plus Shake under 10 s. Hit pips beside it (icons with Bounce when a hit lands).
2. **Trap tracker** (side panel, compact): the three traps with how far along each one is, read from the shared FloodState, BurnerState and PantryState (e.g. "Hot Burner: salt ✓ · knob ○"). It shows what to do without a rulebook.
3. **Danger alert:** a flashing edge plus "HE SEES YOU!" or "HIDE!" when the chef is noticing or chasing *you* (`ChefState.target` is your wallet).
4. **Toasts** (ToastHostLayer): "HIT! Chef burned his hand (2/3)", "Someone got thrown out!", and "1 minute left!".
5. **Cinematic layer:** the letterbox bars, the caption line, the SKIP button and the goal card.
6. **End screens:** THE KITCHEN IS YOURS! with the time it took, or THE CHEF WINS. Both show "next fight in Ns".

**Style:** the kit's default Decentraland look first. A custom kitchen theme (warm colours, a chunky display .ttf) comes later, as polish.

## Build order (each step playable on its own)

1. **Server clock:** `ready`, `timeLeft`, the `lost` phase and the reset. A temporary SKIP-only intro sends `ready`. _Test: the clock runs out and the kitchen resets._
   **Built, not yet played.** `src/chef/server.ts` (startFight on the first `ready`, the clock, `timeUp` → `lost` + `gloat`, reset after `FIGHT.lostSeconds`); `src/intro.ts` (title card freeze, START → random floor hole → `ready`, resent every 2 s while waiting; after any reset a 3 s "NEXT FIGHT IN" and back to a hole); `src/ui.tsx` (clock mm:ss, red under 60 s, THE CHEF WINS banner, the title card). The chef can't see a player whose intro is showing. Numbers in `FIGHT` (`src/chef/shared.ts`). To test the loss quickly, set `timeLimit` to ~20 temporarily.
2. **DUCK installed, HUD rebuilt:** **Built.** `@stom66/dcl-ui-component-kit@0.5.0` installed; `npx @stom66/dcl-ui-component-kit copy-assets` copied its PNGs to `assets/images/ui-component-kit/` and Font Awesome TTFs to `assets/fonts/` (unused so far; delete them before deploy if size matters, or keep and credit). It compiles against our auth-server SDK build. `SetupUiComponentKit` also installs the kit's pointer-input workaround, so check that clicking trap props still works. All layers live in `src/ui.tsx`. clock, pips, end screens. _Test: the HUD in desktop preview, plus a quick check at phone width._
3. **Shot runner, letterbox, captions, SKIP:** **Built** in `src/cinematic.ts` (camera spots in `SHOTS`, staging in `STAGE`). The real chef, his cone and his line are hidden on your screen while your intro plays. shots 1–4 and 7 (the room tour and goal card, no NPC yet).
4. **The staged grab:** **Built**: a stand-in chef walks in, spots the "Previous Pest" AvatarShape, lifts him into his hand (parented, so he's carried), walks to `TOSS_SPOT` and throws him along the real throw arc onto the bin, seen from an alley camera. the stand-in chef and the NPC grab and throw (shots 5–6).
5. **The lose sequence:** **Built** in `src/chef/ending.ts` (`LOSE_SHOT`): frozen, a camera between him and the room's centre, held for `FIGHT.lostSeconds - 3`. the chef gloats, the camera shot, the banner.
6. **Trap tracker, danger alert, toasts.** **Built** in `src/ui.tsx`: the tracker (top right) reads the trap states, the alert flashes the screen edge when `ChefState.target` is you (yellow for notice, red for chase), and toasts cover GO!, each hit, each catch, and 60 s / 30 s left.
7. **Owner playtest:** time the whole thing from arrival to the end screen, then tune. After that, the multiplayer test with more players.

## Owner playtest 1 and fixes

- **"The cinematic loops":** the Explorer log shows the scene was hot-reloaded 5 times in ~50 s (11:02-11:03) as another session saved chef files; each reload restarts the intro. No run lasted long enough to finish the intro, so a real loop isn't ruled out yet. Retest with nobody editing files.
- **The chef walked through the prep tables:** fixed. Every stand-in walk now follows the real chef's routes (`findPath` from `chef/nav.ts`). The tour uses the front aisle, and the catch starts where the tour ends.
- **The pickup wasn't visible:** reworked. He now stops so the human is right under his reaching hand, and the camera cuts to a close side-on shot for the grab, timed to the Reach clip (hand down at 0.4 s, scooped into the palm by 1 s). He holds the human up for a line, then carries him with CarryWalk on a carry shot. The wind-up and release are seen from inside, and the camera only cuts to the alley once the human is through the window.

## Owner playtest 2: jittery carry, fixed (not yet replayed)

- **The cinematic NPC rubber-banded while carried.** The Explorer walks an AvatarShape toward its Transform at ~4-6 m/s unless a Tween drives it (npcs skill, avatar-shape-npcs.md), so parenting it to a hand moving at ~9 m/s made it fall behind and catch up. It's no longer parented: each carry leg gives it its own Move tween, hand to hand, the same length as the chef's leg (`walk(..., carried)` in `src/cinematic.ts`). The wind-up and throw are tweens too.
- **The player jittered when carried in gameplay.** Three causes in `grabAndThrow` (`src/chef/client.ts`): each 0.2 s move aimed at where the hand *was*; moves were awaited one after another, leaving a gap to fall in; and the palm's solid box teleported under the player's feet every step. Now the palm collider is removed after the settle (back on let-go), each move aims `CARRY_LEAD` seconds ahead along his smoothed velocity, and the moves are fired every `CARRY_STEP` (0.15 s), each lasting `CARRY_OVERLAP` longer, so the next starts before the last ends. The palm glides linearly with them.

## Owner playtest 3: a fake human for every carry (not yet played)

The tween and step fixes above still left the carry glitchy: an AvatarShape (and the real player) is moved and animated by the Explorer itself, so it lagged its position and played its own run loop mid-throw. Owner's call: replace it with a stand-in model in the intro **and** in gameplay.

- **The stand-in (`src/pest.ts`):** `assets/Models/pest/pest.glb` (0.5 MB), the Referee rebuilt by `art/pest/build_pest.py` with five clips: Sneak, Scared, Dangle (sitting in the palm, legs kicking; origin at his seat), Tumble (the scene spins him head over heels), Land (splat on his back). Scale 1.6 → ~1.8 m.
- **Intro:** the "Previous Pest" AvatarShape is gone; the stand-in sneaks in (a shorter sneak, clip speed matched to his pace), recoils when spotted, dangles in the palm, tumbles through the window and splats on the bin.
- **Gameplay (`src/chef/client.ts`):** on a grab, *every* screen spawns the stand-in where the caught player stood and drives it frame by frame from the drawn chef: scooped up with Reach, held at `PALM_HOLD` while he carries, wound up over his shoulder with Throw, flown along `THROW_ARC`, landed on the bin. The caught player is frozen, watches through a camera that follows the hand (then the alley), and their real avatar waits at `PARK` (an invisible ledge high over the alley inside a hide-avatars box on every screen). When the stand-in lands, they're put on the bin, the camera is released and `thrown` is sent as before. If the carry ends early, they're dropped where the stand-in was. The palm box and the stepped `movePlayerTo` carry are gone. No server change.
- **Trade-off:** the stand-in doesn't wear the caught player's outfit.
- **To check:** the camera switch at the catch is seamless; other players don't see the caught avatar slide off toward `PARK` before it's hidden; the throw timing against the Throw clip; the landing spot.

## Owner playtest 4: the bucket trap (not yet played)

The stand-in carry was smooth, but the caught player has to look like themselves. We checked the suggestion of an AvatarShape dressed in the player's wearables (`getPlayer()`): the SDK docs (npcs skill, avatar-shape-npcs.md) say moving an AvatarShape cancels its emote and it falls back to its walk cycle, and it can't be puppeted frame by frame, so it would bring the run loop and rubber-banding back. **Owner's call: trap them under something instead.**

- **The trap (`src/trap.ts`):** the kitchen's bucket (`assets/Models/kitchen/bucket.gltf`, 4 m across, 3.2 m tall), upside down, no colliders. It's opaque, so nobody is carried and nothing is swapped in view.
- **Gameplay (`src/chef/client.ts`), on every screen:** with Reach, the bucket comes down from his hand over the caught player, sits a moment, then goes up onto his palm (`PALM_HOLD`) and follows his drawn body while he carries. With Throw it's wound up over his shoulder and flown along `THROW_ARC`, tumbling, and it lands rim-down on the bin lid (`TRAP_LANDS`). After `REVEAL_AFTER` (1 s) it tips off and rolls into the alley (`TIP_TO`) and is cleared after `TRAP_GONE_AFTER`.
- **The caught player stays real:** frozen where they stand, hidden under the bucket by a hide-avatars box (every screen) from the slam on. Their camera follows the bucket from outside. When it lands, they're moved onto the bin (`BIN_FEET`) and the hide box moves with them; when it tips off they're revealed, get their camera and controls back, and `thrown` is sent. If the carry ends early, the bucket just vanishes and they're uncovered where they were. The `PARK` ledge is gone. No server change.
- **Intro:** the stand-in human (still `src/pest.ts`) sneaks in and is trapped the same way; the bucket is carried, thrown, lands on the bin and tips off to show him flat on his back.
- **To check:** the bucket's size against the room (scale it in `trap.ts` if needed); that it covers an avatar completely; the camera switch at the catch; and, with two players, whether the other player briefly sees the caught avatar move from the catch spot to the bin.

## Owner playtest 5: reloads, smoother capture and carry (not yet played)

- **"The scene keeps reloading":** Player.log shows a reload at 19:52:50 UTC, right after the chef animations session rewrote `chef_mouse.glb`, `chef_mouse.blend` and `build_mouse_chef.py`. Any save in the scene folder reloads the preview (and replays the intro). This session now type-checks with `npx tsc --noEmit` and runs one `npm run build` at the end of a change.
- **The chef himself moved in 10 Hz pulses** (an exponential catch-up toward each server pose), and the bucket on his palm pulsed with him. Now each pose starts a straight glide from where he's drawn to the new pose over `GLIDE_SECONDS` (0.12 s, a bit longer than the 0.1 s gap), so he moves at a steady speed; he turns toward a new heading at `TURN_RATE`. This smooths his walking everywhere, not just in carries.
- **Capture:** the bucket swoops over and down onto the player (a curve, tipped 30° toward them and levelling out, accelerating into the slam), squashes on impact (`thump` in `src/trap.ts`), then rises straight up and over onto his palm with ease-in/out.
- **Throw:** one smooth curve through the arc points (`smoothPath`, Catmull-Rom) at a steady speed instead of straight legs with corners; a squash on landing on the bin; the tip-off eases.
- **Intro:** the same swoop, squash and curved throw, driven every frame (`over()` in `src/cinematic.ts`) instead of chains of short tweens; at each corner of his route the stand-in chef now turns on the spot and the bucket swings round with his hand instead of jumping.

## Owner playtest 6: pickup and carry good; the throw and the landing reworked (not yet played)

- **Owner:** being picked up and carried in the bucket now feels good. The throw through the window still looked odd, and the bucket should fall away the moment it hits the dumpster.
- **The throw is a real lob now** (`lob()` in `src/trap.ts`): a parabola from his hand to the bin lid at a steady sideways speed (`THROW_SPEED` 32 m/s, about 1 s), bulging `THROW_LOFT` (8 m) above the straight line, so it peaks just over his hand and passes the window at about y 23. It flips end over end exactly once (`THROW_FLIPS`) and comes down rim-first. Before, it flew straight legs through hand-placed points and spun on two axes at once.
- **It falls off as it lands:** it hits the lid and goes straight off into the alley in a short lob (`FALL_TO`, `FALL_SECONDS`), turning over to land mouth-up. To make that safe, the caught player is moved onto the bin when the bucket is *released* (still hidden), so they've arrived on every screen by the time it lands; they show `UNCOVER_AFTER` (0.12 s) into the fall and get their camera and controls back after `HAND_BACK_AFTER` (0.35 s). The intro does the same, with the cut to the alley as it passes the window.
- **The intro human was the same size as a player** (~1.8 m), which read small from the intro's cameras: now 50% bigger (`SCALE` 2.4 in `src/pest.ts`, ~2.7 m, still under the bucket). Player scale in gameplay is unchanged.

## Owner playtest 7: grabs at different heights, and a beat under the bucket (not yet played)

- **Owner:** players get caught on the floor, on tables or on shelves, so the pickup needs animations for different heights; and the bucket should sit for a beat so the player realises they're caught before he carries them off.
- **Heights:** the server only catches players below `CHEF.catchMaxHeight` (22 m), so two clips cover it (`GRABS` in `src/chef/shared.ts`, picked by the caught player's height): **GrabFloor** (below 9 m: floor, low ledges) is a deep squat, palm at ~4.3 m; **GrabTable** (worktops, tops at 14.4 m) is a reach forward at chest height, palm at ~17.7 m. Both are new actions scripted by `art/chef/build_mouse_chef.py` (every existing clip, including hand edits, was kept) and are 2 s long: hand down on the bucket at frame 10, held and shoving to frame 34, hand slides under and lifts into CarryWalk's palm by frame 48 (`GRAB` timing). His arms are short, so the floor grab needed the squat; palm heights were measured from the animation file.
- **The bucket is 20% bigger** (`SCALE` in `src/trap.ts`: 4.8 m across, 3.84 m tall), so its top meets his palm in both clips.
- **He steps in to line his palm up:** he catches from up to 10 m away, so on a catch the server now steps him (over 0.4 s, only if the way is clear on the nav grid) to where his pressing palm is right over the player, facing them. The bucket comes down there.
- **The beat:** the bucket comes down at 0.42 s and stays there to 1.42 s while he presses on it; it rattles twice as he shoves (they're banging about inside); then it's lifted. `CHEF.pickupSeconds` (2.4 s) is unchanged. The intro uses GrabFloor with the same beat; his "Stay in there" line now plays during it.

## Risks

- **The DUCK kit and the auth-server SDK build:** untested together. If they clash, we fall back to plain React-ECS with the kit's PNGs.
- **Camera cuts while the avatar is frozen:** need checking at the room's scale (third-person camera near the huge chef).
- **The real chef hidden locally during an intro:** if he's chasing another player right then, that player still sees him normally. This is fine, but noted.
- **Mobile:** chained tweens are missing on mobile (v1.15). The NPC's throw should use single tweens triggered from a system, not TweenSequence.
