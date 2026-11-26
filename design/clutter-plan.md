# Clutter plan: restaurant kitchen (draft)

_Status: **agent draft for the owner to react to.** Nothing here is agreed or built. It works from the accepted pass-4 greybox ([greybox note](kitchen-greybox.md)) at ~16× scale on 9×6 parcels. Positions are rough metres in scene space (x left→right, z front→back) so the pieces can be placed straight from this list._

## How to read it

Every piece has one **job**:
- 🛡️ **Cover:** breaks the chef's view on the open floor, or is a place to hide.
- 🪜 **Route:** a way up or across.
- 🎯 **Trap prop:** part of a mischief chain; glows when it's the next step.
- 🎨 **Dressing:** realism and charm; matte and clearly not interactive.
- 📍 **Landmark:** one big, readable thing per zone, for orientation.

**Priority:** **P1** = needed to play the first three traps or to cross the room safely · **P2** = makes the zone read as a real restaurant · **P3** = polish and later traps.

**Ground rules** `[agent-proposed]`:
1. **Only interactive things glow.** Dressing never does, so beginners never press scenery.
2. **Cover comes in chains across the open floor**, with gaps you have to dash across. The chef's routine decides when a gap is safe. Never make a straight, fully covered corridor.
3. **Cover sits low.** It hides a crouching-height avatar (~2 m) from a ~28 m chef only at a distance; up close he looks over it. So cover works best in the middle of the aisles, away from his stand points.
4. **Every station has one obvious way up**, visible from the floor in front of it, plus at most one secret one.
5. **Budget:** shared texture atlas (the concept-art style); aim for **≤ 40 materials** and **≤ 20 textures** for clutter, well under the ~115 / ~57 limit. Reuse a few models many times (crates, cans, plates) rather than lots of unique ones.

---

## 1. Cooking line (back wall: Hot Burner)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Salt shaker** (big, on the line beside the stockpot, ~x 66) | 🎯 | P1 | Hot Burner step 1: push it into the soup. Tall enough to read from the floor. |
| **Burner knob** (exists) | 🎯 | P1 | Step 2, after he leaves for milk. Make it a chunky dial you stand on or push. |
| **Stockpot + steam** (exists) | 🪜🎯 | P1 | Updraft route and the soup he tastes. |
| **Ladle and spoon rest** by the range | 🎨🪜 | P2 | The ladle leans off the counter edge as a mini-ramp to the range top. |
| **Ticket rail with order slips** above the line | 🎨 | P2 | Strong "restaurant" read; hanging slips sway. |
| **Pans on the back of the range**, a **sheet tray** in the oven window | 🎨 | P2 | |
| **Oven mitt on a hook** at the oven end | 🎯 | P3 | For the later Hot Tray trap. |
| **Fryer baskets hanging** | 🎨 | P2 | |
| **Hood lights** (warm strip) | 📍 | P2 | Landmark: the glowing hood reads from anywhere in the room. |
| **Under-line shelf: stacked sheet pans, a bucket** | 🛡️ | P2 | Hiding spot at floor level along the back aisle. |

## 2. Dry storage (left wall: Pantry Avalanche)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Heavy cans on the top shelf** (exists as a block) | 🎯 | P1 | Avalanche step 1: push them to the edge. Several cans that roll off together. |
| **Flour sack** you hide on the top shelf | 🎯 | P1 | Avalanche step 2: he reaches up for it, the shelf tips. Starts on the floor or a low shelf. |
| **Shelf contents:** rice sacks, jars, boxes, oil tins, onion bags | 🎨🪜 | P2 | Uneven heights double as **steps between shelves** (a second way up besides the towel). |
| **Rolling ladder or step stool** leaning on the racks | 🪜 | P2 | Human-scale for the chef, so it's a big ramp to the players. |
| **Spilled rice or beans** on the floor below | 🎨 | P3 | Hints that things fall from here. |
| **"DRY STORE" sign** above the racks | 📍 | P2 | Landmark. |

## 3. Walk-in corner (front-left)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Walk-in door** (exists): strip curtain, cold glow, frost | 📍 | P2 | Landmark: cold blue light spilling from the gap. The chef steps in and out of sight. |
| **Milk crates stacked by the door** | 🛡️🪜 | P1 | Cover at the walk-in and a step onto the left counter's top. |
| **Delivery boxes and a hand truck** | 🛡️ | P2 | Cover in the corner where onboarding players arrive. |
| **Milk jug** (giant) | 🎯 | P1 | What he fetches during the Hot Burner chain; he carries it back. |
| **Mop bucket and mop** | 🛡️ | P2 | Movable-looking cover; the mop leans as a ramp. |

## 4. The pass (front wall)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Plates stacked in towers** on the pass counter | 🪜🛡️ | P2 | Plate stacks as steps up to the pass, and cover on top of it. |
| **Heat lamps** (exist): warm orange glow | 📍 | P2 | Landmark for the front of the room. |
| **Order bell, ticket spike, garnish tubs** | 🎨 | P2 | The bell could ring when an order comes in, a sound cue that the chef heads here. |
| **Utensil drawer** in the pass counter | 🎯 | P3 | For the later Snap! trap (tip a mousetrap in). |
| **Plated dishes waiting** | 🎨 | P3 | Silly scale gags (a giant meatball). |

## 5. Dining-room doors (front-right)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Porthole windows** with warm dining-room light and blurred diners | 📍🎨 | P2 | Sells the world beyond the closed doors. The chef's entrance. |
| **Kick plates and a "STAFF ONLY" sign** | 🎨 | P2 | |
| **Bus tubs of dirty dishes** stacked by the doors | 🛡️ | P2 | Cover in the open front-right floor. |
| **Coat hooks with aprons and a chef jacket** | 🎨 | P3 | |

## 6. Dish pit (right wall: Sink Flood)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Sink plug** on the dish counter (previously a sponge) | 🎯 | P1 | Flood step 1: pick it up, carry it on your head to the dish sink, drop it in the drain. |
| **Tap handle** (exists as a block) | 🎯 | P1 | Flood step 2: turn it on. Big lever you push. |
| **Spreading water and suds** on the right-hand floor | 🎯 | P1 | The payoff: a growing flat surface plus bubbles. He slips here. |
| **Dish rack tower** and **dishwasher** with steam vents | 🪜 | P2 | The dishwasher steam is a second, smaller updraft onto the dish counter. |
| **Soap bottle** (pink, from the concept art) | 📍 | P2 | Landmark. Huge and readable. |
| **"WET FLOOR" sign** | 🎨🛡️ | P2 | A joke about the flood, and cover. |
| **Window over the sink** (exists) with a dangling plant | 🎨 | P2 | The throw exit. Daylight streams in. |

## 7. Back-right corner (ramp and back door)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Trash cans and recycling bins** by the back door | 🛡️ | P2 | Floor cover where the ramp starts. |
| **Bags of potatoes and onions** | 🛡️🪜 | P2 | Lumpy steps up onto the ramp side. |
| **Back door** (exists): push bar, light under the gap | 🎨 | P2 | |

## 8. Centre: prep tables

| Piece | Job | P | Notes |
|---|---|---|---|
| **Cutting board, knife, vegetables** on table 2 | 🎨🛡️ | P1 | The chef's chopping station. Veg piles are cover on the tabletop. |
| **Blender** on table 1, under the pot rack | 🎯 | P3 | Later Blender Blowout trap; the pot rack drops on him. |
| **Pots and pans on the pot rack** (exists as a slab) | 🎯🎨 | P2 | Dangling pans; the finale/Blender payoff. |
| **Stand mixer, flour bowl, rolling pin** (concept art) | 🎨🪜 | P2 | The rolling pin can lie as a log bridge between the two tables (a route over the aisle). |
| **Undershelves: stockpots, colanders, sheet pans** | 🛡️ | P1 | Makes "hide under the table" read clearly, with gaps to peek out. |
| **Hanging tea towels** on the table edges | 🪜 | P2 | More towel climbs (exists for table 2). |

## 9. The open floor (aisles)

This is the risk zone the owner described ("fast if you're willing to cross in the open"). Clutter tunes how risky it is.

| Piece | Job | P | Notes |
|---|---|---|---|
| **Rubber floor mats** in front of each station (from the concept art) | 🎨 | P2 | Mark where the chef stands, so players learn his stops. |
| **Dropped food islands:** a fallen tomato, a lettuce leaf, a bread crust, a potato | 🛡️ | P1 | 4–6 cover spots per aisle, spaced so a crossing is 2–3 dashes. |
| **Floor drain grates** | 🎨 | P2 | |
| **Mousetrap launch pads** (exist): make them read as real mousetraps | 🪜 | P1 | |
| **Crumb trails** leading toward the next trap step | 🎨 | P2 | A gentle beginner hint. Not glowing, so they don't break rule 1. |

## 10. Overhead

| Piece | Job | P | Notes |
|---|---|---|---|
| **Ceiling** (currently open) and **pendant lights** | 🎨📍 | P2 | Closes the room for mood. Check the steam and glide heights first. |
| **Shelves on the walls** above the line and the dish pit | 🪜🎨 | P3 | High routes for gliders. |

## 11. Alley (outside the throw window)

| Piece | Job | P | Notes |
|---|---|---|---|
| **Dumpster with a lettuce-filled lid** (exists as a bin) | 📍 | P1 | The landing spot, clearly soft and silly. |
| **Brick wall, crates, a cat** (giant, sleeping) | 🎨 | P3 | |
| **Hole back in** (exists) | 🪜 | P1 | Big, obvious, close to the landing. |

---

## Rough counts against the budget

- **P1:** about 25 placements from about 15 unique models (props for the three traps, floor cover, undershelf cover, milk crates, alley).
- **P1 + P2:** about 120 placements from about 45 unique models.
- At a low-poly 300–1,500 triangles each, that's comfortably under 200k of the ~540k triangle budget. Materials stay small on a shared atlas. These are estimates, to check with the scene metrics once the models exist.

## Open questions for the owner

- Which props will the team **model** and which come from the **free catalogs** (Creator Hub asset packs, OpenDCL)? The kitchen packs may cover crates, sacks, plates and cans.
- Does the **open ceiling** stay (more glide routes) or close (more mood)?
- Should the floor cover be **fixed** or **shuffled per fight** (part of "each playthrough a bit different")?
