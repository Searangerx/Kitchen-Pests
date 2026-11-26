# UI pass: review and asset list

_Agent review of `src/ui.tsx` plus live screenshots from the local preview (Unity Explorer, 3440×1369 ultrawide): the lobby, the countdown and the first seconds of a fight. Not yet seen: the chase alert, hit toasts, end screens and mobile. Nothing is changed yet; the owner picks what to do._

_Update: the owner approved the code-only fixes. Fixes 1–10 and 12 are built in `src/ui.tsx`, `src/chains/index.ts` (tracker line heights, a one-hint tier) and `src/chef/client.ts` (overhead line off, `SHOW_OVERHEAD_LINE`). Also fixed: the caption showed a line's key instead of the voiced wording ("A HUMAN?!..." instead of "Mon dieu! A HUMAN?!..."). They type-check, but have **not yet been seen in-world**: the preview was down while another session was editing `src/chef/brain.ts`._

## What works

- The layer structure is solid: clock and pips, tracker, alert, toasts, caption, cinema, fade. Every state the game needs has a screen.
- Clear hierarchy in the HUD: gold titles, white body text, and motion (pulse, shake, bounce) used only when something changes.
- The chef's caption under the toasts is a real readability win over his overhead 3D text.

## Problems found

### Bugs and readability (code fixes, no art needed)

1. **The vote button text overflows.** "VOTED · TAKE IT BACK" at 22 px is much wider than the 300 px button, so the label spills over the panel and the green fill shows only as a sliver behind the middle of the text (seen in the countdown screenshot).
2. **The lobby subtitle is wrong during the countdown.** When everyone has voted it still reads "Explore the kitchen. Votes 1 / 1" under "FIGHT STARTS IN 4".
3. **The tracker can't be read over the kitchen.** 13 px text, finished or upcoming steps at 25% white, on a 72% panel. Over the bright beige walls and the shelves, the dim lines disappear completely (seen in the fight screenshot). It is also the largest UI element on screen.
4. **The tracker shows during the lobby.** All six chains and their "do this now" hints are listed while the traps are locked and the chef is out.
5. **Two different centre lines.** The clock, the lobby panel and the caption sit in the *interactable* area, which leaves out the left HUD column, so their centre is shifted right. The GO toast and the goal card use the full screen. Stacked, they zig-zag: the caption in the screenshot sits about 240 px right of the GO toast above it.
6. **The lobby panel touches the clock pill.** Two gold-bordered boxes meet with almost no gap, so they read as one cluttered block.
7. **The chef's overhead 3D line draws behind the clock**, and duplicates the caption at the bottom.
8. **The caption box is a fixed single line (860 × 58).** Longer chef lines will spill out of the box. It should allow two lines.
9. **Special characters.** `✓ › ·` in the tracker and `✕ ◀ ▶` in the diary are not guaranteed on every Explorer (the SDK guidance says Unity has gaps and the phone app is untested). Icons are safer.
10. **Single-line text has no `textWrap: 'nowrap'`.** The desktop client can break a word that doesn't fit ("TAKE IT BA / CK").

### Mobile (not tested; from the code and the 1600 × 720 phone canvas)

11. **The tracker can be taller than a phone screen.** It starts at 120 px and can reach 600 px tall, which is the whole 720 px phone canvas. It also runs into the bottom-right action buttons.
12. **The intro SKIP button sits bottom-right**, where the phone's jump and action buttons take the taps.
13. **The put-down (F) touch button has no icon**, unlike the crouch button.
14. **Custom fonts don't show on the phone app.** If we add a display font, any big title that must look the same on phones needs to be an image.

### Look

15. **The look is a generic game template**: dark brown glass with gold rounded borders and the default sans font. The kitchen itself is warm and cartoony (checkerboard floor, red gingham, wood shelves, a recipe card on the wall), and the UI shares none of it.
16. **The hit pips are plain circles.** This is the score of the whole game and it has no personality.

## Proposed direction: "the kitchen pass"

Make the UI look like things you'd find in a restaurant kitchen. That fixes the contrast problem too: dark ink on paper reads over any background.

| Screen | Now | Proposed |
|---|---|---|
| Trap tracker | dark text panel | **Order tickets on a ticket rail.** One paper slip per trap with its icon and the steps. Finished steps are struck through, the current step is bold and has an arrow, and a trap he's wise to gets a red "86'd" stamp. Lures share one slip at the bottom. |
| Clock + hits | brown pill, circles | **A kitchen timer** (steel dial or egg timer) for the clock. The hits are **chef hats that get squashed**, or plates that crack, one per hit needed. |
| Lobby | brown panel | **The specials chalkboard**: "THE CHEF IS OUT", votes in chalk, a ticket-stub button. |
| Chef caption | brown bar, "CHEF:" | **A speech bubble with the chef's face** on the left. The portrait does the "who is talking" work. |
| Alert | flat red edge + banner | Soft red **vignette** for chase and yellow for notice, plus a chef **eye icon** in the banner. |
| Toasts | brown box | Paper slips. HIT! is a big **stamp** (image), and GOTCHA! has a bucket icon. |
| End screens | brown box | A **silver cloche / plate** card for the win and a "CLOSED" sign for the loss. |
| Goal card | text | The **KITCHEN PESTS logo** as an image, with three short lines under it, each with an icon (glow, lure, eye). |

Code-side rules for the pass: every panel is a nine-slice PNG (`textureMode: 'nine-slices'`), all minimum sizes go up (tracker text 16+ px, anything read while moving 20+ px), one centre line for every centred element, the tracker only shows on the phone in a collapsed form (one line per trap, tap to expand), and no special characters (icons instead).

## Assets to have made

General specs: PNG with transparency, sRGB. Icons are **256 × 256**, a single centred silhouette with about 16 px of padding, delivered in **two versions: white** (tinted in code) **and full colour**. Nine-slice panels have **plain, even edges and centres** (the phone app tiles those parts rather than stretching them, so a gradient or a pattern in them repeats); put all detail in the corners. For each panel, tell us the slice size (how many px each corner is).

### Panels and frames (nine-slice)

| # | Asset | Size | Notes |
|---|---|---|---|
| P1 | Order ticket (paper slip) | 256 × 256, corners ~40 px | Off-white paper with a faint print line. Optional torn bottom edge, kept in the bottom corners. The main tracker card. |
| P2 | Ticket rail | 512 × 64 (left/right caps ~48 px) | Steel bar with a clip, sits across the top of the tracker. |
| P3 | Timer frame | 512 × 128, corners ~56 px | Brushed steel or enamel, for the clock and hits strip. |
| P4 | Chalkboard | 512 × 256, corners ~64 px | Wood frame, dark green/black board. For the lobby, and possibly the goal card. |
| P5 | Speech bubble | 256 × 128, corners ~48 px, **plus a separate tail** 64 × 64 | White, thick outline. The chef caption. |
| P6 | Button | 256 × 96, corners ~32 px, **3 states**: normal, hover, pressed, **plus** "selected" (green) | Ticket-stub or enamel sign style. Vote, SKIP, diary buttons. |
| P7 | Big result card | 1024 × 384, corners ~96 px | Win: plate / cloche. Loss: a "CLOSED" sign variant. |
| P8 | Vignettes | 1024 × 1024, soft-edged, transparent centre | One red (chase), one yellow (notice), one gold sparkle (hit flash). Stretched over the screen, so it does not need to tile. |

### Icons (256 × 256, white + colour)

| # | Icon | Use |
|---|---|---|
| I1–I6 | Burner flame · walk-in door (or snowflake) · tap with water drop · oven mitt · pepper mill · flour sack with cans | One per trap, on its ticket |
| I7–I10 | Blender · radio · service bell · order ticket on a spike | One per lure |
| I11 | Music note | "Now playing" toast |
| I12–I14 | Empty box · tick · "do this next" arrow | Step states on the tickets (replaces ✓ › ·) |
| I15 | "86'd" or "HE'S WISE" rubber stamp | A trap he's wise to |
| I16 / I17 | Chef hat, clean · chef hat, squashed | Hit pips (empty / landed) |
| I18 / I19 | Chef eye (seen) · ear or "?" (heard) | Alert banner |
| I20 | Bucket | GOTCHA! toast |
| I21 | Skip arrow (>>) | Intro SKIP |
| I22 / I23 / I24 | Close X · page left · page right | Diary (replaces ✕ ◀ ▶) |
| I25 | Put down / drop item | Phone F button. **Match `crouch_icon.png`**: white outline only, 256 × 256 |

### Portraits

| # | Asset | Size | Notes |
|---|---|---|---|
| A1 | Chef head, front view | 256 × 256 | For the speech bubble. Optional extra moods: angry, hurt, smug (gloat). Could be a render of the existing model. |
| A2 | Guide / narrator head | 256 × 256 | Only if the narrator lines get a portrait. |

### Lettering (images, so they look the same on phones)

| # | Asset | Size |
|---|---|---|
| L1 | **KITCHEN PESTS** logo | ~1024 × 256 |
| L2 | **HIT!** stamp | ~512 × 192 |
| L3 | **GOTCHA!** | ~512 × 192 |
| L4 | **THE KITCHEN IS YOURS!** | ~1024 × 192 |
| L5 | **THE CHEF WINS!** | ~1024 × 192 |
| L6 | **GO!** | ~384 × 192 |

### Font (no artist needed)

One chunky display `.ttf` with an open licence (for example Lilita One, Bangers or Fredoka, all SIL OFL) for titles and numbers on desktop, falling back to the built-in sans on phones. Text stays the built-in sans. Add it to the itch credits.

## Order of work

1. **Now, code only:** fixes 1–10 and 12. That's a few hours and doesn't wait on art. The DUCK kit already ships Font Awesome icons (`assets/images/ui-component-kit/atlas-icons-font-awesome.png`) that can stand in for I12–I24 until the real icons arrive.
2. **When the panels arrive (P1–P6):** reskin the tracker, the clock and the caption first. They are on screen the whole fight.
3. **When icons and lettering arrive:** trap icons on the tickets, hit pips, stamps, the logo.
4. **Phone pass:** the collapsed tracker, then check the whole flow on a phone.

## Kitchen pass built (from Kitchen_Pests_UI_Pack.zip)

Art in `assets/images/ui/`, resized to its drawn size (nine-slice corners draw at slice fraction × texture px). The trap list is a clipboard with a clip, with an icon per trap and lure and tick / arrow / box steps in dark ink. The clock is the timer bar with the stopwatch, whose face fills red as time runs out (`pie.png`: 16 frames drawn in code, because scene UI can't rotate the wedge). Hits are chef hats, clean or squashed. The lobby, popups and end screens use chalk banners made from the timer bar art. GO!, HIT!, GOTCHA!, VICTORY! and the logo come from the pack's lettering. The chef caption is in the speech bubble, and the vote button and SKIP use the pack's buttons. The phone F button uses the white put-down icon. **Type-checks; not yet seen in-world** (the preview had dropped the scene). Slice values are estimates to check on screen.

Still open, from the art:
- No red / yellow screen-edge glow (only the old gold concept). The alert section was being changed by another session, so it isn't reskinned yet.
- No loss lettering: BUSTED! reads as "caught" (GOTCHA! covers that), so the loss screen is text. A "TIME'S UP!" or "THE CHEF WINS!" lettering would fill it.
- The put-down icon is filled while `crouch_icon.png` is an outline: one should be redrawn to match.
- The chalkboard, result card and ticket rail exist only as old concepts with mid-edge decorations; the timer bar stands in as the general banner.
- The chef portrait is unused: the bubble's hat says who's talking.

## Note: the Creator Hub UI Designer

The HUD is hand-written code in a single `src/ui.tsx` built on the DUCK kit. **Don't open the Creator Hub's 2D UI editor on this scene**: the first time it opens, it backs up `src/ui.tsx` to `src/ui.tsx.bak` and deletes it. Keeping this UI as code is the right call; the tracker and toasts are data-driven, which the editor can't express anyway.
