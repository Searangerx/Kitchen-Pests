# Kitchen model polish plan

Review renders: `design/renders/` (built in Blender straight from `main.composite`, Workbench shading).

**Budget:** the editor reports **81k / 540k triangles**, 11 / 115 materials, 2 textures. We can afford roughly 3–4× the current geometry and still have well over half the budget free. Keep the two-texture setup (atlas + decals). New detail should be geometry that uses atlas tiles, not new textures.

---

## What the review found

### Sink and tap (Dish Sink, Dish Tap)
| Problem | Evidence |
|---|---|
| **The tap goes through the wall.** The red lever leans back toward the wall and reaches DCL x = 126.32. The wall face is at x = 126.0, so the lever pokes 0.32 m into the wall and crosses the wooden window sill. | `sink_side.png`: lever knob inside the sill |
| The sink is a slab sitting **on** the counter: a 7.2 × 12 × 0.35 steel block with square-cornered, slope-sided wells cut into it. It looks like a tray, not a basin. | `sink_front.png`, `sink_high.png` |
| The wells are trapezoids with 0.45 m sloped walls, have no corner radius, and their floors are flat. The drain is a flat charcoal disc. | `sink_high.png` |
| Nothing sits between the sink and the wall: no backsplash and no faucet deck, so the tap stands on the rear rim like an afterthought. | `sink_front.png` |
| The tap is an odd shape: a box spout with a pump-style lever, built from 10-sided lathes that look faceted. | `sink_side.png` |

### Drawers and cupboard doors (all four counters)
- `counter()` in `art/kit.py` builds every Left, Line, Pass and Dish counter front. Each **drawer is a 0.3 m decal box** (`drawer2`), and **its handle is painted on**. Each **door is a decal box** (`panel_cream`) with one steel bar for a handle. The raised panel is painted too. Seen at an angle (`dish_drawers.png`) they read as stickers: no shadow gap, no reveal, no depth.
- Because all four counters share this one helper, fixing it improves every counter in the kitchen at once.

### Other things worth doing (ranked by how often the player sees them)
1. **Counter tops:** a flat 0.8 m slab with no front nosing, no drip edge and no upstand against the walls. Commercial steel tops have a rolled front edge and a 1–2 m backsplash upstand.
2. **Faceted small props:** the stand mixer, blenders, pepper mill, rolling pin, soap bottle, radio, jars, tomatoes and cabbage all use low lathe or sphere counts, and you can see the flat facets (`prep.png`). These are cheap to fix by raising segment counts, adding bevels and using smooth shading.
3. **Prep tables:** square box legs with no feet, and flat-sheet undershelves. Round tube legs with bullet feet, plus turned-down shelf edges, would make them read as real catering steel.
4. **Line station:** the oven doors are decals. Real door handle bars and proud knobs would help, because this is the most-seen hero piece.
5. **Dry rack:** the jars and sacks are boxy with label decals. Rounder sacks with tied necks would help. Low priority.

---

## Plan

**Status:** phases 1 and 2 are done and exported (`art/p_polish1.py`, then `p_zfix`). The owner chose to let the handles become ledges (option b).
- **Tap:** the root cause was the window sill, which hangs over the sink deck. The new tap has a low body, and its spout runs under the sill and rises in front of it.
- **Not yet checked in the Explorer:** the flood chain, the mitts in the sink, and climbing.

**Round 2 (`art/p_polish2.py`):**
- **Range:** grates, burners and drip pans; a back riser with an overshelf; proud oven doors with lit windows; a knob panel; the pot and pans sitting on the grates.
- **Salt:** now lives on the overshelf and topples to pour into the pot (code: burner.draw.ts, fx.ts, sfx.ts; reach 12).
- **Tap:** centred on the sink and aimed at the fill basin.
- **Dishwasher:** built-in, under an extended worktop; the radio moved onto that worktop. The secret's way out is now the chase behind the worktop, and the Steam Dishwasher zone moved to x 123.2, 5.4 m wide.
- **Timer and mitts:** spread out; the mitts are off the oven-secret exit.
- **Removed:** the floating drawer steps and the Crate Stair. The den behind the left-counter doors has no dedicated route up now.
- **Nav grid:** not regenerated.

Each phase is a self-contained rebuild followed by the standard tail (below). Phases are ordered by visibility and risk.

### Phase 1: Sink and tap (fixes the clipping)
**Sink (`p_structure.py: sink()` → `s_dish_sink`):**
- Rebuild it as a **drop-in commercial double basin**:
  - rolled 0.15 m rim flush to the counter
  - wells with near-vertical walls, 0.4 m corner radius and a slightly dished floor
  - a raised divider with a rounded top
  - basket-strainer drains: a ring, a slotted disc and a dark throat
- Add a **0.6 m faucet deck and a steel backsplash upstand** along the wall side, so the tap sits on a deck instead of the rim.
- **Keep the basin centres, floor depth (−2.1) and rim height** so these gameplay offsets stay valid:
  - `flood.draw.ts` `DRAIN_OFFSET` / `SINK_FULL_HEIGHT`
  - `oven.draw.ts` `MITTS_IN_SINK`
  - `flood.ts` tap-stream `at`
  - `sink_water`, `sink_overflow`

  If any of them moves, update those constants in the same change.

**Tap (`p_sheet1.py: tap_lever()` → `tap_lever` + `_glow`):**
- Replace it with a **commercial gooseneck / pre-rinse tap**:
  - deck flange
  - a smooth 24-segment swept gooseneck (the `tube()` helper from `p_traps2.py`)
  - a wrist-blade lever handle that swings **sideways, along the wall**, never back toward it
- Fit check: every vertex must stay at DCL x ≤ 125.7, so it clears the wall by 0.3 m.
- Keep the spout outlet over the current stream point (122.1, 41) so `Tap Stream` and the splash still line up.
- Re-export the glow shell. Keep the entity name and origin, so the Hub entry and `piece('Dish Tap')` sounds don't change.

### Phase 2: Real drawers and doors (`kit.py: counter()`)
For each bay:
- **Carcass face frame:** steel stiles and rails with a 0.15 m shadow reveal around each front, and dark recess faces behind it.
- **Drawer front:** a 0.35 m deep box with bevelled edges and a real inset panel (the face is inset, then the centre is raised 0.08 m).
  - Wood atlas tile instead of the decal.
  - A **D-pull handle**: two standoff posts and a round 12-segment bar, standing 0.5 m proud.
- **Cupboard door:** the same raised-panel construction in cream, with a vertical D-pull and two visible hinge knuckles.
- **Toe kick:** recessed, which the current charcoal plinth already roughly does.

Estimated ~600–900 tris per bay × ~35 bays ≈ **25–30k tris** in total.

**Collision decision (needed before building):** the counters use collision mask 3, so every visible mesh is a physics collider. Real handles and proud fronts become **ledges a mouse can stand on**, and that changes climbing routes. There are two ways to handle it:
- **(a) Recommended:** add a plain `*_collider` box per counter (the pattern `g_alley_walls` already uses) and turn the visible mesh's physics off. Climbing stays exactly as it is today.
- **(b)** Keep mask 3 and accept the new footholds, then play-test the routes.

The `Drawer Left 1–11` climbing steps are separate pieces and are not affected either way.

### Phase 3: Counter tops
- Add a rolled front nosing (a quarter-round lathe strip) and a 1.5 m steel upstand wherever a counter meets a wall (Left, Line, Dish).
- About 3k tris.

### Phase 4: Smoothness pass on hero props
- Raise lathe/blob segments: 6–10 becomes 16–24.
- Add bevels to boxy appliances (mixer, blenders, radio, soap bottle).
- Use smooth shading with the 42° sharp-angle split that is already in `B.obj`.
- Props: `p_chef_props.py`, `p_sheet1–3.py`, `p_traps2.py` items. About 10–15k tris.

### Phase 5: Prep tables and line station
- Prep tables: tube legs, bullet feet and turned-down shelf edges.
- Line station: oven handle bars and proud dial knobs.
- About 5k tris.

**Total after all phases:** roughly 130–140k / 540k triangles.

---

## Standard tail after every phase (from the project's notes)
1. Run the generator, then `p_traps2.py` → `p_traps3.py` (bell, walk-in leaf and cat stay separate) → `p_zfix.py`. The new geometry must not put a decal face flat against an opaque face, or p_zfix will strip it.
2. After any furniture footprint change, run `node art/chef/build_navgrid.mjs`. The hand truck blocks two cells at the walk-in, so check those before regenerating.
3. Swap the models through the Hub (`hub.py` / place_*.json). Keep no `*.composite` copies inside the scene folder.
4. Run `npm run build`, then check in the Explorer: the sink flood chain from start to finish, the mitts in the sink, and the climbing routes on each counter.
