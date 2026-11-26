# Exploratory try: kitchen greybox

**What we're trying (owner request):** "get a greybox mocked up and we can spot trouble areas." This is exploration only: no metric, no verdict. Where a spot can't be solved, the owner's fallback is a mouse hole.

**Build boundary:** the Test Scene, now 3×3 parcels (48×48 m), at the chosen ~8× scale. The room is in the Creator Hub, so every piece can be moved there. Code in `src/index.ts` adds behaviour and reads each piece's position by name, so moved pieces keep working.

**Colour key:** yellow = ways to get around (drawers, ramp, towels, launch pads) · orange-red = trap stations · dark teal = mouse holes · wood = shelves and the island top · blue-grey = counters · see-through blue = steam.

## Layout (world metres; x runs left→right, z runs front→back, y is up)

| Area | What's there |
|---|---|
| Room | Walls 24 m high, kitchen x 1–47, z 1–35. No ceiling. A window in the back wall (x 20–28, y 9–17) leads to a garden strip (z 36–48) with the **Lettuce Bin** and **Hole Garden**. |
| Back wall | **Counter Back** (top 7.2 m). **Stove Top** (Hot Burner station) at x 33–43, **Stove Knob** on its front, **Soup Pot**, and the **Steam Column** above it (y 7.4–21.4). **Oven Door** below. **Towel Oven** climbs from the floor to the counter (x 32.5). |
| Left wall | **Fridge** (front-left, 14.4 m tall). **Counter Left**. The **Pantry** (z 19–30): shelves at 3.6 / 7.2 / 10.8 / 14.4 m, with **Pantry Cans** (Avalanche station) on the top shelf. **Towel Pantry** climbs from the 7.2 shelf to the top shelf. |
| Right wall | **Counter Right** with the **Sink Basin** and **Sink Tap** (Flood station) at z 8.5–13.5. **Ramp Sink** (about 31°) runs up beside the counter from z 16 to z 28. |
| Front wall | **Counter Front** with a staircase of 7 half-open **Drawer Front** steps (0.9 m rise each, x 10–20.5). **Chef Door** at the front-right. |
| Island | x 16–32, z 14–22, top 7.2 m. A cabinet half with 5 **Drawer Island** steps (1.2 m rise each, deliberately steeper than the front stairs, to compare). An open half with a **low shelf** at 2.6–2.9 m that you can hide under. **Pot Rack** hangs at 17 m. |
| Holes (quick travel) | Front ↔ Back, Left ↔ Right (Right is on the back counter near the right corner), Pantry ↔ Door, Garden → Left. Walk up to a hole's mouth to pop out of its partner. |
| Launch pads | **Mousetrap Launch 1** (floor, front-left) launches toward the stove wall. **Mousetrap Launch 2** (floor, back aisle) launches toward the pantry. |
| Chef stand-in | Code-built, about 14 m tall (body, mouse head, a dark nose showing which way he faces, hat). He walks fridge → chopping board → sink → stove → pantry and back, pausing 5–8 s at each station, at 3.5 m/s. He has no sight and no chase. |
| Spawn | Front-centre floor (x 26–28, z 8–10), facing the island. |

## First-guess numbers (all to tune in-world)

Hole pop radius 1.2 m · launch strengths 50 and 55 · steam force 30 (1.5× while gliding, per the SDK skill) · towel climb 1.2 s · chef speed 3.5 m/s (a lap is roughly 50 s).

## Things to look at (agent suggestions; nothing agreed)

- How long the key runs take: spawn → each station, station → nearest hole.
- Do the drawer stairs work, and does the 1.2 m island rise need a running jump or double jump, compared with the 0.9 m front rise?
- Do the towels feel like a climb, or like a teleport?
- Can you get high on the steam and glide from the stove to the pantry top shelf (the mockup's steam arc)? Does gliding make the floor pointless?
- Where do the launch pads actually land you?
- Camera: under the island's low shelf, close to the chef, between the shelves.
- Does the 14 m chef read as huge, and does his walk leave useful gaps?

## Build log

- scene resized to 3×3 parcels. The old grab-and-throw room was removed from the scene; its code was moved unchanged (not called) to `src/grab-throw-try.ts`.
- 59 greybox pieces placed through the Creator Hub, and the save to disk was checked. The sink was moved and the ramp shifted so the chef can reach the sink. The spawn point was moved into the kitchen.
- `src/index.ts` adds the hole travel, launch pads, steam lift, towel climbs and the walking stand-in chef. The type-check passes. **Not yet seen in-world.**
- one agent preview launch. The Explorer opened, but its automation server didn't answer ("fetch failed"), the same as in the grab-and-throw preview, so I didn't retry. **Next:** the owner plays it with the Creator Hub's Play button.

## Observations

_(none yet)_

**Pass 1, owner, walked in the Explorer** (owner's report):
- The layout is OK.
- The player feels **too big**. Everything should look about **2–3× bigger** to the player than it does now.

## Pass 2: rescaled 3× (~24× real)

**Owner's choice:** 3×, over 2× and a tall-but-compact variant. Scene now **9×9 parcels (144×144 m)**. The layout is unchanged; every position and size is ×3 (kitchen x 3–141, z 3–105; garden z 108–144), **except player-sized things**, which kept their size:
- **Mouse-hole mouths** (1.4 × 1.8 m) and **launch pads** stay player-sized.
- **Drawer stairs** keep jumpable steps instead of growing (a 3× step would rise 2.7 m, more than a double jump): **front** 17 steps of 1.2 m (x 30–55.5), **island** 15 steps of 1.35 m (x 48–70.5). These read more like small ledges than real drawers at this scale. How they look in-world is open `[OPEN: owner, once seen]`.

**Key heights now:** counters and island top 21.6 m · pantry shelves 10.8 / 21.6 / 32.4 / 43.2 m · fridge 43 m · steam 22–64 m · pot rack 51 m · walls 72 m · window 27–51 m · chef ~45 m to the hat.

**Code numbers changed (guesses):**
- Chef speed 3.5 → 7 m/s, not ×3: 10.5 m/s would outrun a running player. A lap is about 340 m, roughly 50 s walking plus 30 s of pauses.
- Launch strengths 50/55 → 87/95. Range grows with the square of launch speed, so this is about √3×. Untested.
- Steam force 30 → 40.
- Towel climb 1.2 → 3 s.
- Stove stand point moved to x 110, so the chef doesn't clip the sink ramp.

**Bug fixed:** the pantry towel's start point was off the edge of the shelf, so it could never trigger. Each towel now knows which side you start from.

**Consequences to watch** (agent, from the defaults, not measured): crossing the room is about 14 s at a run. A glide from counter height carries about 130 m, which is the whole room. Climbing 21.6 m by drawers takes 15–17 jumps.

- rescale applied through the Creator Hub (79 pieces, checked on disk). The type-check passes. **Not yet seen in-world.**

**Pass 2 walk, owner:** it launched after clearing a stuck Explorer helper (`abgen.exe`) that was blocking a launcher update. The 3× scale is "a hair too big"; **2× (~16× real) might have been the right number.** → Pass 3.

## Pass 3: 2× the first greybox (~16× real)

**Owner's call** after walking pass 2. Scene **6×6 parcels (96×96 m)**; kitchen x 2–94, z 2–70; garden z 72–96. Same layout, everything at 2/3 of pass 2, with player-sized pieces kept:
- Holes and pads keep their size and move with the room.
- **Drawer stairs:** front 11 steps × 1.2 m (x 20–36.5), island 10 steps × 1.35 m (x 32–47.5). The 11 extra steps from pass 2 were deleted.

**Key heights:** counters and island top 14.4 m · pantry shelves 7.2 / 14.4 / 21.6 / 28.8 m · fridge 28.8 m · steam 14.8–42.8 m · pot rack 34 m · walls 48 m · window 18–32 m · chef ~30 m to the hat.

**Code (guesses):** chef 7 m/s (unchanged) · pads 71 / 78 (about √2× the first pass) · steam 35 · towel climb 2 s · stove stand point kept clear of the sink ramp.

- the Creator Hub's link dropped after a launcher update, so with the owner's OK (scene closed in the Hub) `main.composite`, `scene.json` and `entity-names.ts` were edited directly. Backups of the pass-2 files are in the agent's scratchpad. The scene metadata (6×6 layout, spawn x 52–56 / z 16–20) was updated in both the composite and `scene.json`. A full `npm run build` passed, and every piece fits inside 96×96 m. **Not yet seen in-world.**

**Pass 3 walk, owner:**
- **The scale is right** (~16×, 2× the first greybox).
- The room may need to be **physically larger** (more floor area) and designed **more like an actual kitchen**, with **doors leading to other places**, "even if you can access them". _Agent read-back, not confirmed:_ probably "even if you *can't* access them", meaning doors as set dressing that suggest a world beyond the kitchen. `[OPEN: owner to confirm]`

## Pass 4: restaurant kitchen at ~16×

**Owner's direction:** keep the ~16× scale; make the room physically larger and more like a real kitchen, specifically a **restaurant kitchen**, with doors to other places as **closed set dressing**. The floor plan follows the GDD's *Restaurant floor plan (proposal)*, which the owner approved for a greybox ("Yes, greybox it").

**Scene:** **9×6 parcels (144×96 m)**. Kitchen interior x 2–126, z 2–94; the alley is x 128–144. Walls 48 m (no lid); counters 14.4 m. 82 pieces.

| Area | Pieces |
|---|---|
| Back wall | **Line Counter** (x 20–110) with **Range Top** (Hot Burner), **Burner Knob**, **Stockpot** + **Steam Column** (y 15–46), **Oven Doors**, **Fryer**, **Hood** (over the fryer end only, so the steam can rise). **Towel Oven**: floor → line. |
| Left wall | **Walk-in Door** (closed). **Counter Left** with an 11-step **drawer stair** (1.2 m). Dry-storage **racks** (shelves 7.2 / 14.4 / 21.6 / 28.8 m) with **Rack Cans** (Avalanche) on top. **Towel Rack**: shelf 2 → top. |
| Right wall | **Dish Pit Counter** with **Dish Sink** + **Dish Tap** (Flood). **Ramp Dish Pit** (rises toward the front, top at z 66). **Back Door** (closed). **Throw window** z 36–52, y 18–32, out to the alley and the **Alley Bin**. |
| Front wall | **Pass Counter** (steel, x 24–80), **Pass Window**, **Heat Lamps**. **Dining Door Left/Right** (closed; the chef's entrance). |
| Centre | **Prep Table 1** (back, z 54–66) and **Prep Table 2** (front, z 30–42): steel tops at 14.4 m on four legs, with an undershelf at 3.5 m to hide under. **Pot Rack** over table 1. A 10-step **milk-crate stair** (1.35 m) at table 1's left end. **Towel Table**: floor → table 2. |
| Holes | Front (under the pass) ↔ Back (under the line, left) · Left (under the racks) ↔ Right (under the dish pit) · Corner (front-left, by the walk-in) ↔ Back Right (under the line, right) · Alley → Left. |
| Pads | **Mousetrap Launch 1** (front-left) → toward the cooking line. **Mousetrap Launch 2** (left aisle) → across toward the dish pit. |
| Chef | walk-in → prep table → range → dish pit → pass → dry storage, at 8 m/s; about 95 s per lap including station pauses. |
| Spawn | x 58–62, z 18–22, facing into the room. |

**Guesses to tune:** launch strengths 92 / 95 · steam 35 · towel climbs 2 s · chef speed 8 m/s.

- built **live in the Creator Hub** through a small script that talks to the Hub's MCP server directly, using the scene's `.mcp.json`. That was needed because this agent session's built-in link went stale when the Hub restarted. All 82 pieces were checked on disk (positions, colliders, editor registration). `src/index.ts` was updated (new hole, towel and pad names, the restaurant chef loop; a missing piece now logs once instead of every frame). The type-check passes, and every name the code uses exists in the scene. Backups of the pass-3 scene and code are in the agent's scratchpad. **Not yet seen in-world.**

**Pass 4 walk, owner:**
- **"Scene feels great."**
- Moving around **takes effort**, but you can **get anywhere fairly quickly if you're willing to risk crossing out in the open.** _Agent note:_ this matches the intended risk/reward of the floor layer (fast but exposed) versus the safer routes (holes, counters, under tables).
- **Next (owner):** plan the **details and clutter**.
