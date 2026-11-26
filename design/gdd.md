# Game Over 2026 entry — working design

_Working title: Kitchen Pests · Status: the whole loop is built and played solo end to end (intro → fight → win or lose → reset). Six trap chains (Hot Burner, Walk-in Lock-in, Sink Flood, Oven Mitts, Pepper Sneeze, Pantry Avalanche) with a random set switched on per fight, plus four lures. The real mouse chef model is in, all 156 chef lines and 5 narrator lines are approved, and the scene is at about 37% of its triangle budget. Still to do: multiplayer and phone tests, a timed run by a beginner, and publishing (World deploy, GitHub repo, itch page, [draft](itch-submission.md)), all from the start of the jam. The notes below record earlier work; later work is in decisions.md and the plan notes._

## Chosen direction: Kitchen Pests with stealth and mischief chains (owner)

**World twist (owner): an alternate universe where humans are the vermin.** The chef is a **humanoid mouse** (the owner will model him). The players, as their own human avatars, are the tiny pests in his giant kitchen.
- _Agent read-back (the owner's next message builds on players as tiny humans; the rest has no objection so far):_ this flips earlier wording. Where the doc says "mouse" for the players, read "tiny human". The traps he sets (trap 4) are traps for humans, and his entrance line becomes something like "HUMANS? In MY kitchen?!". The players' entrances are still called mouse holes. It also fits the rule that players keep their own avatar.

**Owner's design:**
- Kitchen Pests is the chosen concept.
- **Traps work as mischief chains**, in the spirit of mischief-sandbox games like *Untitled Goose Game* (the reference is for the style of play only; nothing from it is copied). Players do several things one after another, the chef reacts to each, and the chain builds up to the actual "attack" on him.
- **Stealth:** players must stay out of the chef's sight while he works. They sneak around the kitchen, setting off things the chef then has to deal with.

**Kitchen and chef routine (owner):**
- The kitchen should be **interesting and semi-realistic**: real kitchen things and plausible (if slapstick) accidents.
- The chef **has his own tasks to complete** while players sneak around; he isn't just waiting for mice.

**Proposed chef routine** `[agent-proposed]`: he's cooking one dish in a loop of stations, roughly fridge (fetch ingredients) → chopping board → stove (stir the soup) → blender (sauce) → sink (wash up) → oven (check the roast), then round again. Each station is about 5–10 s, so a lap takes about 45 s. His back is turned at predictable moments, and every trap hooks onto one of his stations, so his routine decides *when* each trap can be sprung.

**Trap chain menu (agent proposals; the owner picks two to go with the stove, or swaps):** each one is solo-friendly, 2–3 steps, uses only "press nearby" actions and pushing things along, and ends in a hit with a big animated, voiced reaction.
1. **Hot Burner** (the owner's own gag): salt in his soup → he stomps to the fridge for milk → switch the burner on → he spots a mouse on the stovetop and slams his fist onto the hot burner.
2. **Sink Flood:** pick up the sink plug, carry it to the dish sink and drop it in the drain (it was a sponge that slid itself in; the carry is an experiment, and flour and the oven mitts may follow) → turn the tap on → water spills over and spreads across the tiles → he rushes over, slips and crashes to the floor.
3. **Blender Blowout:** nudge the blender lid loose → twist the speed dial to MAX → when he makes his sauce, it explodes in his face; blinded, he staggers back into the hanging pans, which come down on his head.
4. **Snap!** (the pests turn the tables): he sets mousetraps as part of his routine. Push an armed trap along the counter → tip it into his utensil drawer → knock his ladle onto the floor so he reaches into the drawer for a new one, and SNAP.
5. **Hot Tray:** turn the oven to max → drag his oven mitt under the fridge → when he checks the roast, he grabs the tray bare-handed and juggles it, howling.
6. **Pantry Avalanche:** push the heavy cans to the edge of the top shelf → hide his flour up there → he reaches up for it, the shelf tips, and the cans rain down on him.

**Chosen (owner):** the **first playable** has **Hot Burner, Sink Flood and Pantry Avalanche**. **Eventually all six.**
- **Variety and scaling (owner):** each playthrough should be a bit different. With more players, the game offers **more trap options** and the chef has to be **hurt more times**, for balance.
- **Proposed numbers** (agent proposal, **approved by the owner**): each fight switches on a random set of the built traps.

  | Players at the start | Traps switched on | Hits to win |
  |---|---|---|
  | 1 | 4 | 3 |
  | 2–3 | 5 | 4 |
  | 4+ | all 6 | 5 |

  Players are counted when the fight starts; someone who arrives mid-fight joins in without changing the numbers.
- **Consequence:** the variety only kicks in once more traps are built than a solo fight needs (at least 4). With the first three traps alone, every playthrough uses all three.
- Open: how many of the six fit into the jam week? Every trap means a set piece, chef animations and voice lines.

**Feasibility notes (agent, documentation only):** all six use the same building blocks: a glowing object you press, an authored animation of it moving, and an authored chef reaction. The flood needs the water to "spread" (a growing flat surface works; there's no fluid simulation). The avalanche and the pans need authored falls (no item physics). Nothing here is tested.

**Fight structure (owner):** three trap chains, **all available from the start, in any order**. Each finished chain lands one hit on the chef, and **three hits win**. Several mice can work on different traps at the same time.

**Proposals that follow from it (agent, not decided):** `[agent-proposed]`
- **The anger escalates with hits taken, not with which trap:** after each hit he looks around more often, moves faster, and his lines get more frantic. This keeps a boss rhythm even with no fixed order.
- **Keeping beginners and the 5 minutes on track:** each trap's next step glows. If nobody has made progress for a while, the chef's own grumbling points toward an unfinished trap ("Nobody touch my blender while I'm busy!").
- **One reaction at a time:** if two traps go off together, he deals with them one after the other, which could make a satisfying double hit with friends.
- _Superseded:_ the earlier proposal of three chains in a fixed order, one per phase.
- **Time budget for checking:** about 45 s onboarding, about 3 × 55 s for the chains, about 30 s ending.
- **Make his sight impossible to miss** for beginners who don't know stealth conventions: a visible cone or glow on the floor where he's looking (a shape on the floor, not a real light), his head clearly turning, and a voiced warning ("Hm? What was that…?") before he actually spots you. There are obvious hiding spots, such as under a tea towel or behind the bread bin.
- **The reactions are the reward:** every mischief step gets a big animated, voiced reaction from the chef. That's the team's strength, and it's also how players learn what worked.
- **Example stove chain (an illustration, not a rule):** push the salt shaker into his soup → he tastes it, gags and stomps to the fridge for milk (his back is turned, and that's your opening) → switch on the burner knob → he comes back, spots a mouse on the stovetop and slams his fist down → you dash away, and his fist hits the hot burner.

**Decentraland fit (agent, documentation only):**
- The chef working at fixed stations (pot, fridge, sink) fits authored walking routes well. No pathfinding is needed.
- "Can he see me?" is scene logic: distance and angle from his head, plus a ray check so hiding behind objects counts.
- Each mischief step is a "press nearby" action on a highlighted object.
**Player mode (owner): one shared chef, played together.** Every mouse in the kitchen faces the same chef. One player can distract him while another sets up the trap.

**Consequences to settle (agent, from the platform notes; not decided):**
- **Shared vs personal:** the chef's position, attention, mood and health, the state of the mischief chains (salt in the soup, burner on) and the boss phase are **shared**. Being chased, caught and thrown is **personal**: each player's own client moves only that player, while the others see the chef's grab and the avatar fly.
- **Arriving alone, decided (owner):** the solo fight is complete. One mouse can finish every chain and win; with friends it's faster and funnier. No step may require two players.
- **Who the chef chases, decided (owner):** the **first player he sees**. After catching and throwing them, he **goes back to where he saw any other human** and does a short look-around for them. Then, if nobody turns up, presumably back to his routine (agent assumption).
- **Late arrival and restart:** what someone sees when they join mid-fight, and when the fight resets (after a win? when the kitchen empties?).
- **Sync research done:** [sync-research.md](sync-research.md). **Decided (owner): the Multiplayer Server**, holding the chef's brain, the trap states and the hit counter, with animation and the personal grab-and-throw on each client. Serverless sync is the fallback.
- **Implementation route (technical, open; superseded by the research above):** Decentraland's built-in peer-to-peer sync can share the chef and chain state without a game server, but one player's client has to "run" the chef, and that has to hand over cleanly when that player leaves. A Multiplayer Server is the other route: it's sturdier but needs a different SDK branch and more setup. Pick it from what the fight actually needs. Either way it's real extra work in a one-week jam.

**Getting spotted (owner):** the chef **chases** you, and reaching a hiding spot makes him give up. If he **catches** you, you're sent back. Owner's wish: he physically picks you up and throws you out a window, and you come back in through a mouse hole. 

**Grab-and-throw: Decentraland fit (agent, from the SDK skills; documentation only, not tested):**
- **Not possible directly:** the player's avatar can't be attached to the chef's hand, and scene code can't set the player's position frame by frame.
- **Possible as a staged illusion**, from supported pieces:
  1. On a catch, freeze the player's controls.
  2. Slide the player smoothly up to where the chef's hand closes; the scene can move the player to a point over a set duration. This is timed to the chef's grab animation.
  3. Optionally the player's avatar does a flailing upper-body emote (documented to keep playing during a scene-driven move; unverified).
  4. The chef winds up, and a one-shot launch push sends the player flying out the open window.
  5. The player lands outside (a soft spot, like a bin of lettuce) right next to a mouse hole, so the walk back in takes seconds.
- **Fallback, if the slide looks bad:** a camera cut to the chef throwing, a "whoosh", then the player is teleported straight to the mouse hole.
- **Open checks:** how the slide looks next to the chef's hand collider; whether the smooth move behaves the same on phones; that a crowd of players still reads clearly.
- **Tried (owner, desktop):** the palm picked the player up and threw them out the window, so the staged approach works there. Early glitches (jumping into the catch, the pad edges, the push sometimes clearing the wall) have fixes that are not yet retested. Details: [the try note](grab-throw-try.md).

**Proposed `[agent-proposed]`:** caught = **thrown out, back in through the mouse hole**, keeping all chain progress, so the only cost is about 10–15 s. This fits 5 minutes and stays friendly for beginners.

## Jam brief (facts from the jam page, itch.io/jam/game-over-2026)

- **Theme:** a final boss fight in Decentraland, beatable in **5 minutes or less, onboarding included**.
- **The entry has three parts:** onboarding → boss fight → conclusion. It needs a recognizable boss, a clear objective, working mechanics and a satisfying victory.
- **Build window:** The experience must be new work from the build window listed on the jam page. Reusing code, assets and tools is allowed. See the jam page for the kickoff workshop schedule.
- **Freeze:** after the deadline, don't redeploy until winners are announced (or you're disqualified).
- **Deploy to a Decentraland World:** your own (needs a NAME) or one requested from RGL (not guaranteed). It must be public and playable at submission.
- **Also required:** a public GitHub repo with an open-source license, and an itch.io submission (title, description, World name, controls, team names, wallets in the private field, repo link, third-party credits).
- **Judging (7 criteria, equal weight, 1–5 stars each):** Boss Design · Boss Mechanics · Gameplay & Controls · Challenge & Victory · Creativity & Originality · World Design & Presentation · Technical Quality.
- **Optional extras the page mentions:** leaderboards, multiplayer, alternative endings, replayability.
- **AI-assisted development is allowed.**

## Current project state

- Creator Hub scene "Test Scene": empty, **1 parcel (16×16 m)**, SDK7 latest.
- Open: whether a boss arena needs more parcels. A World can hold more; the size follows the concept.
- _Update:_ resized to 2×2 parcels (32×32 m) for the grab-and-throw try. The final footprint is open under Level layout.

## Team strengths and audience (owner)

- **Strengths:** reliable voice acting generated with the team's Qwen 3 setup; modeling and animation.
- **Audience:** the players and judges are mostly not "video game people". They are unlikely to read instructions and don't know common game conventions. **The fight must be friendly to complete beginners.**

## Concept seed: "the kitchen" (owner, not committed)

- **Arena:** a kitchen scaled up so the players are the size of mice or cockroaches.
- **Boss:** a chef trying to get rid of the pests while they run around the kitchen.
- **How you hurt him:** use the kitchen against him. Example: turn on the stove, then bait the chef into slamming his fist onto the hot burner.
- **Combining:** players can use and combine different kitchen objects to attack the boss in different ways.
- **Owner's worry:** it may take too long to play within the 5-minute limit. The owner is open to other concepts.

**Agent notes (proposals, not decisions):**
- The time risk comes mostly from *discovery*: free-form combining asks players to work out what to do, which is exactly what beginners won't do quickly. A small number of obvious traps, used in order, fits 5 minutes far more easily than an open sandbox. `[agent-proposed]`
- The chef's voice could be the instructions. His threats tell players what to do without any reading (for example, "Get near my stove and I'll SMASH you!"). This builds on the team's voice-acting strength. `[agent-proposed]`
- Rough time budget to check: about 45 s onboarding, about 3 min fight, about 30 s ending, leaving about 45 s of slack for confused players. `[agent-proposed]`

## Decentraland constraints

**Owner constraints:**
- Don't replace the player's character model; players keep their own avatar. Replacing it is generally frowned upon.
- Keep the mechanics to what the engine handles well.

**Platform notes (agent, from a review of the official SDK skills; documentation, not tested here):**
- **Being "tiny" means building the world huge.** The avatar stays normal size; the set, props and boss are scaled up. Height limit: 330 m in every scene (keep gameplay below about 200 m). At 10× scale a chef is about 18 m tall and a kitchen about 40 × 40 m, roughly 3 × 3 parcels.
- **Well supported:** walking and jumping; a "press E nearby" or click action on an object; zones that detect where the player stands; telegraph shadows and rings; authored movement of objects; GLB boss models with animation clips; knockback pushes on the player; teleporting the player back to a respawn point; spatial sound and voice clips; a simple health HUD.
- **Scene logic we write ourselves:** health, damage, boss phases and win/lose. The engine has no built-in combat.
- **Riskier or not established:** item physics (thrown objects need an authored path, not real physics); precise platforming for beginners; mouse aiming (no equivalent on phones); full darkness (sky-time control doesn't guarantee it; at most 8 lights and 2 shadow-casting ones; some graphics settings switch lights off); a free inventory or combining system; obstacle-aware boss pathfinding.
- **Mobile gaps (v1.15):** chained tween sequences and player nametags are missing; movement and collision differ a little. Phones are an open choice: whether to support them is still to be decided.

## Concept menu (agent proposals, none chosen)

_Revised after the owner's constraints: every concept keeps the player's own avatar. Briefs 2 and 5 originally cast the player as a toy or a duck; they now make the player a tiny person in a giant room. Each brief now has a "Decentraland fit" line._

The owner asked for alternatives before committing. Every brief targets about 4 minutes, uses only walking, jumping and one action button, and lets the boss's voice do the teaching. None is researched or tested; the feasibility notes are unknowns, not findings. Readable version: [concepts.html](concepts.html).

**1. Kitchen Pests (owner's seed, tightened)**
**Idea:** you're a mouse in a giant kitchen, and the chef wants you gone. **Episode:** the chef bellows "Stay AWAY from my stove!" A burner knob glows. You run over and press it, and the burner turns red. You stand next to it, the chef spots you and winds up, and his fist's shadow grows on the counter. You scurry off, the fist lands on the hot burner, and he howls and hops around blowing on his hand. **Loop:** the chef's threat reveals the trap → you switch it on → you stand in the target as bait → you dodge → he's hurt, and the next trap opens up (stove → blender → sink sprayer). After the third hit he slips on his own soap and crashes down. **Different because:** the player outsmarts the boss rather than fighting him. **Main risk:** baiting needs the chef to aim at the player reliably; this is the biggest set to build.
**Decentraland fit: good.** The avatar is unchanged and the kitchen is built huge. Traps are "press nearby" actions plus standing zones. The fist slam is an authored animation aimed at the player's position, with a shadow warning. A hit is a knockback push and a lost heart. Drop free combining; it isn't established and is hard for beginners.

**2. Lights Out**
**Idea:** you're toy-sized in a giant child's bedroom at night (your own avatar; the room is huge), and the Monster Under the Bed is the boss. Light burns it. **Episode:** the room goes dark and two eyes open under the bed. Across the floor a lamp glows faintly. A tentacle's shadow sweeps toward you. You dash to the lamp and press it, light floods the room, and the monster shrieks and shrinks back. **Loop:** the monster breaks one light and hunts you → you reach the next one (lamp → night light → flashlight → open the curtains at sunrise for the finale). In the ending, sunlight reveals the "monster" was a pile of laundry and a lost sock. **Different because:** it's the simplest action of all (run, press) and the strongest mood; cute-spooky, not scary. **Main risk:** dark scenes must stay readable on weak computers and phones; the scene has a limit on lights.
**Decentraland fit: risky.** The core depends on darkness and real lights, which is the least certain area: full darkness isn't guaranteed, at most 8 lights, and some graphics settings turn lights off. It would need glowing materials as a backup cue and an early test on a low-end setting.

**3. The Final Round**
**Idea:** a TV game show called *Game Over!* The host is a giant, glitzy robot presenter, and you're the last contestant standing. **Episode:** the host booms a silly question ("What's heavier: a ton of feathers or a ton of bricks?"). Three colored platforms light up and you run onto one. Wrong platforms drop into a foam pit with confetti. A right answer fires a spotlight cannon at the host and his hairpiece flies off. Between questions comes a "bonus round": giant dice roll at you and you dodge them. **Loop:** spoken question → stand on your answer → the host is hit or you lose a life → he gets angrier and the platforms start moving. **Different because:** everyone already knows how a quiz show works, and it leans hardest on voice acting. **Main risk:** judges may score a quiz lower on "Boss Mechanics" than a fight; the dodge rounds have to carry the action.
**Decentraland fit: very good.** Standing on a platform is a zone check. Trapdoors and rolling dice are authored movement. The host is one animated model with voice clips. Answers should be pictures or one big word, so beginners don't have to read.

**4. Snowball Showdown**
**Idea:** a cranky giant yeti on a mountaintop, and you're in a snowball fight with him. **Episode:** the yeti scoops up snow and a blue ring appears where it will land, so you step out. The snowball bursts into glowing chunks. You click one to pick it up. The yeti throws back his head to roar, which is your moment. You click again, the shot flies true (it aims itself), and the yeti sneezes. **Loop:** dodge → grab → throw while he's open. In phase 2 he rolls giant snowballs, and in phase 3 he starts an avalanche. In the ending he catches a cold and sneezes himself off the mountain, or makes friends when you give him a scarf. **Different because:** the most classic, readable boss fight, built around one big expressive creature, which suits the team's animation strength. **Main risk:** how picking up and throwing feels in Decentraland is untested.
**Decentraland fit: medium.** Carrying a snowball works by attaching it to the avatar's hand. There's no item physics, so the throw has to be an authored arc that homes in on the yeti, and that should suit beginners anyway. A short test of picking up and throwing would settle how it feels.

**5. The Bath Duck Rebellion** `[agent-proposed wildcard]`
**Idea:** you're tiny, stranded in a giant overflowing bathtub full of rubber ducks, and the boss is a giant, furious bath sponge king who wants to scrub the tub clean of ducks. **Episode:** the sponge king rises from the bubbles, bellowing "You ducks have SQUEAKED your last!" The water level rises and falls with his attacks. You hop between floating soap bars and pull a glowing plug chain, and the whirlpool drags him toward the drain. **Loop:** ride the moving water → reach the glowing weak spot (plug chain, hot tap, shower head) → the boss is pulled, scalded or soaked heavy. He finally squeezes himself dry into a tiny crumb. **Different because:** the arena itself moves (rising water, floating platforms). **Main risk:** moving platforms are hard for beginners, and the water effects add technical cost.
**Decentraland fit: poor.** It leans on the riskiest things for beginners and the engine: jumping between moving platforms (and phones handle moving platforms differently) and there's no swimming. Suggest parking it.

## Onboarding (in progress)

**What the first ~45 s must teach a total beginner** (agent, from the decisions above):
1. You're tiny, and the chef is the enemy.
2. Glowing things can be pressed.
3. Stay out of his sight, and hide if he chases you.
4. The goal: hurt him (the number of hits shows on screen).

**Platform guidance (official SDK skill *build-ui*, "show, don't tell"):** no rules pop-up and no in-world rulebook. Any sign says one thing in 10 words or fewer. Put the first target in the player's opening line of sight, glowing. Teach one action by letting the player do it once safely. Anything longer comes from a character, one line at a time.

**Options offered to the owner (agent proposals, none chosen):**
1. **Mouse-hole briefing:** you start inside the mice's home in the wall. An old mouse (voiced and animated) says two or three lines. You knock a crumb once to practise pressing, then peek through a crack and watch the chef's sight glow sweep past. Then you head out.
2. **The chef's grand entrance:** a short camera shot of the chef stomping in ("MICE? In MY kitchen?!"), then you're in the kitchen with the first glowing step at your feet. You learn by doing, straight away.
3. **Both, compact:** you watch his entrance from inside the mouse hole, practise one press in safety, then head out.

**Chosen (owner): option 3, both, compact**, with a twist:
- **Several mouse-hole entrances around the kitchen.** Each player starts at a random one, so you don't always begin on the same side.

**The walls (owner):**
- Some mouse holes are just **cavities you can sit in for safety**.
- Others **connect through the wall** to other openings, so you can **travel through the wall**.
- **A guide NPC:** a tiny human who lives in the walls gives players guidance right from the start.

**Agent notes (proposals and consequences, not decided):**
- The safety cavities can double as the **hiding spots for the chase**: dive into one and the chef gives up. That links the walls to the stealth.
- The tunnels let a chased player escape and pop out somewhere else, and with friends they make a fast route between traps.
- **The guide can appear in every player's own starting nook.** A character that isn't shared between players runs separately on each player's screen, so one guide written once can greet everyone at their own random hole. It's cheap; a standard Decentraland avatar character works. `[agent-proposed]`
- Superseded: the earlier question of who briefs you (now answered: the guide NPC).

**Tunnel travel (owner): short walk, then pop.** A connecting hole has a small visible passage you walk into, then you're moved to the linked opening on the other side. _Implementation note (agent):_ the "pop" can be the same scripted player move already used in the grab-and-throw test, triggered when you reach the end of the passage. Open: how long the passage is, and whether a chasing chef loses track of you when you pop.
- Being thrown out the window, you come back in through a random hole too. _Agent proposal._

**Proposed for late arrivals** `[agent-proposed]`: someone joining a fight already in progress comes out of the mouse hole straight into it, with only the one-line goal on screen.

## Ending

**What it has to do** (from the jam brief): a **satisfying victory** in about **30 s**, closing a fight that sets a 5-minute limit.

**Options offered to the owner (agent proposals, none chosen):**
1. **The Health Inspector.** On the final hit the chef goes down in one huge slapstick collapse. Then the door swings open: a prim mouse Health Inspector takes one look at the wrecked kitchen and the tiny humans cheering on the counter, and slaps a sign on the door: "CLOSED: HUMAN INFESTATION". The chef wails. A comic twist that pays off the alternate universe.
2. **The humans take the kitchen.** The chef staggers out waving a white napkin in surrender. The guide pops out of the wall and the humans throw a crumb feast on the counter, with a group camera shot of everyone who played. Social and good for screenshots.
3. **The chef flees into a hole.** A role reversal: the beaten chef shrinks back in panic and dives into his own (giant) mouse hole, shouting "This isn't over, you… you VERMIN!" A comic beat with a teaser for more.

**Chosen (owner): option 2, the humans take the kitchen.** The chef surrenders with a white napkin, the guide pops out of the wall, and there's a crumb feast on the counter with a group camera shot.
- **Stretch goals if time allows:** option 1 (the Health Inspector) and/or option 3 (the chef flees into his hole). The owner rates option 1 as the most fun but notes it needs more models and animation.

**Common to any of them** `[agent-proposed]`: a small results card (time taken and who landed which hit), then the kitchen resets for the next fight after a short pause.

## Level layout (in progress)

**Owner's material:** concept art [kitchen-concept-art.webp](kitchen-concept-art.webp) and a top-down mockup [kitchen-mockup.svg](kitchen-mockup.svg). The owner wants to start the layout early, expecting it to take the most time to get right.
- **Concept art:** a rectangular kitchen with one station per wall around a **central prep island**: stove and ovens with a hood on the back wall (a window in the middle of that wall), storage shelves and fridge on the left, sink and counter on the right, cabinets and the exit door at the front. The chef's path **circles the island**. A **pot rack hangs over the island** (marked "finale" in the key). The interactive stations in the top-down view sit in the wall runs (shown in blue).
- **Mockup:** the same zoning (stove/oven at the back, storage/fridge on the left, sink/counter on the right, cabinets/stock at the front, island in the middle), with **two ramps** (one to the island, one to the sink counter), **drawers** beside the storage wall, a **steam route** from the stove arcing to a spot near the storage side, the chef's loop around the island, and three marked spots on the front of the loop.
- _Agent read-back, not confirmed:_ the ramps and drawers read as the players' **ways up** onto counters; the steam arc as a **launch route** from the stove side to the storage side; the three spots on the loop as mouse holes or entry points. `[OPEN: owner to confirm what the steam arc and the three spots are]`

**Scale and footprint** `[OPEN: owner's choice; drives the whole greybox]`. Being tiny means the room is built huge (see Decentraland constraints). Agent arithmetic from typical real kitchen sizes (counter 0.9 m high, 0.6 m deep; room about 6 × 4.5 m), not measured in the client:

| Scale | Counter top | Chef (~1.7 m mouse) | Kitchen | Footprint (+ garden strip for the throw) |
|---|---|---|---|---|
| ~6× | 5.4 m | ~10 m | ~32 × 27 m | 2×2 parcels (current Test Scene) |
| ~8× | 7.2 m | ~14 m | ~48 × 36 m | 3×3 parcels |
| ~10× | 9 m | ~17 m | ~60 × 45 m | 4×4 parcels |

Trade-off: larger reads more "tiny" and gives more room per player, but every run between traps, holes and the chef takes longer inside the 5-minute budget. Crossing times are `TBD: measure in the greybox` (avatar run speed in the client, not assumed here).

**Chosen (owner): ~8×, 3×3 parcels**, "big to be safe"; may be tweaked once the greybox gives a feel for the space.
- **Settled (owner, after walking a 3× pass that was "a hair too big"): ~16× (2× the first greybox), 6×6 parcels:** counters 14.4 m, chef ~28 m, kitchen ~92×68 m, room crossing ~9 s at a run. _History:_ at ~8× the player felt too big ("everything should look 2–3× bigger"); a 3× pass (~24×, 9×9 parcels, counters 21.6 m) came first and was a hair too big. Player-sized pieces (holes, pads, drawer steps) keep their size. Details: [greybox note](kitchen-greybox.md).

**Traversal (owner):**
- **Mouse holes are the quick-travel system** around the kitchen (this extends the earlier "some holes connect through the wall").
- **Extra traversal pieces in the scene** help players get around. Examples from the owner:
  - **Rising steam** (pots, kettle) is an **updraft** that lifts players while they glide.
  - **Mousetraps are launch pads:** stepping on one sends the player flying across the room instead of hurting them.
  - "etc.": more pieces in this spirit `[OPEN: owner to list or approve more]`.
- **More traversal (owner):** the kitchen is set up to *help* players, and traversal **doesn't need to be overly punishing**.
  - **Drawers left partly open, staggered**, so players can hop up them as light steps.
  - **Dish towels or rags hanging off counters** can be climbed like a rope.
  - **Mouse holes are the fallback:** where a spot can't be solved any other way, put a hole there.
  - _Agent note (from the SDK skills, untested):_ there is no climbing move in Decentraland. A towel "climb" has to be faked, e.g. a thin hidden ramp behind the towel, or a zone at its foot that lifts the player up it (the same scripted move as the grab-and-throw, or a continuous upward push). Which one feels right is `TBD: try in the greybox`. Drawer steps must stay within a jump (default 1 m, 1.5 m running, about 2 m with a double jump).
- **Next (owner):** mock up a greybox to spot trouble areas.

**Platform fit for traversal** (agent, from the official SDK skills *player-avatar* and *player-physics*, documentation only, not tested here):
- **The glider is a built-in player move** (the jump button in the air). Scenes can switch it off or tune it, but don't have to add it.
- **Updrafts are documented:** while the glider is open, continuous scene forces are 1.5× stronger, and an upward force **lifts** the player. One-shot launches (the mousetrap) work the same whether or not the glider is open.
- **Client default movement values** (documented defaults, not measured): jog 8 m/s, run 10 m/s, jump 1 m, running jump 1.5 m, double jump 2 m, glide 6 m/s forward with descent capped at 1 m/s.
- _Agent arithmetic from those defaults:_ at 8× a counter top is ~7.2 m, so **players can't jump onto counters**; ramps, steam and launch pads are the only ways up. In the other direction, a glide from a 7.2 m counter carries **about 40 m** forward, nearly the length of the kitchen. Running across 48 m takes about 5 s.

**Consequences to settle** `[agent-proposed, not decided]`:
- **Gliding lets players skip the floor.** Once someone is up on a counter or a steam column, they can sail over the chef's whole floor. That's great for flow and fun, but it weakens the "floor is dangerous" layer and the hiding spots. Options: accept it (the air is visible to his sight cone, so gliding is fast but exposed); lower the ceiling of the routes; or tune the glide (`TBD: decide in the greybox`).
- **Mousetraps now have two jobs.** The trap menu's *Snap!* trap uses the chef's mousetraps against him. They can coexist (the same traps launch players and can be tipped into his drawer), or the launch pads become a different object `[OPEN: owner's call]`.
- **Launches and updrafts need safe landings** away from the chef's path, or each one becomes a way to get caught.
- **Phones:** gliding off and launch support depend on the mobile app version (per the skills); phone support is still an open choice.

**Proposed level-design principles** `[agent-proposed, none agreed]`:
1. **Three layers.** *Walls* = safe (holes, nooks, tunnels). *Floor* = the chef's domain, fast to cross but exposed to his feet and sight. *Counters* = where the traps are, raised and exposed. Each trap means leaving safety and climbing into view, which is the stealth tension.
2. **One trap per wall** (stove at the back, sink on the right, pantry on the left; later traps join walls or the island). Players working different traps spread out instead of crowding, and the chef's position tells everyone which side is safe.
3. **The chef's routine sets each trap's window through distance.** Put the station that *opens* a trap far from it and facing away: e.g. the Hot Burner needs him at the fridge, so the stove sits at the back-right and the fridge at the front-left; the length of that walk is the time players have. Layout and routine get tuned together.
4. **Stations face the walls.** While he works, his back is to the island and the room; the island itself blocks his view across the kitchen. Sight lines come from layout, not just the sight cone.
5. **A way up next to every trap, in-fiction:** a leaning cutting board, a stack of cookbooks or cans, open drawers as steps, matching the mockup's ramps and drawers. Ramps and low steps rather than required jumps (precise platforming is risky for beginners, see Decentraland constraints); step and jump heights `TBD: measure in the greybox`.
6. **Safety is never far.** From anywhere on the floor, a hole or hiding spot within a few seconds' run (number `TBD: tune in the greybox`). The open shelving under the island (in the concept art) is a natural floor-level hiding spot in the middle of his loop.
7. **Holes near each trap**, so random starts and throw-backs land players near work. Two tunnel pairs crossing the room (e.g. sink side ↔ pantry side) give a chased player an escape and a shortcut.
8. **Keep the concept's landmarks:** the window behind the stove for the throw (landing in a garden strip outside, next to a hole back in), the front door for the chef's entrance, viewed from the onboarding nooks, and the pot rack over the island for a later trap (Blender Blowout) or the finale. The island top doubles as the stage for the crumb-feast ending.

**Questions the greybox should answer** (to be set up with the owner; no metrics agreed): how long the key runs take at the chosen scale; whether beginners find the way up to each trap; whether the third-person camera works under the island and close to the huge chef; whether the chef's walk between stations leaves a useful window for each trap.

**Bigger, more realistic kitchen (owner, after the scale walk):**
- **A restaurant kitchen**, matching the concept art (chosen over a big home kitchen or a bistro).
- **Doors to other places are closed set dressing**: they suggest a world beyond (dining room, alley, walk-in), and players can't go through them. The fight stays in one room. This settles the greybox note's open "can/can't access" wording.

**Restaurant floor plan (proposal)** `[agent-proposed, not agreed]`. A real small-restaurant kitchen is about 8 × 6 m, so about **128 × 96 m at 16×**, plus a 16 m alley strip along the right side, outside the back door: about **9 × 6 parcels**. Running across it takes about 13 s (default run speed, not measured), offset by mouse-hole travel.
- **Back wall, cooking line:** range with burners (Hot Burner), ovens below, fryer, a big hood, and the stockpot steam updraft.
- **Front wall, the pass:** a service window with heat lamps and order tickets, plus **swinging double doors to the dining room** (closed; the chef's entrance, which the onboarding nooks look at).
- **Left wall, dry storage:** tall open racks of cans, flour and boxes (Pantry Avalanche), and the **walk-in fridge door** (closed to players).
- **Right wall, dish pit:** a deep sink and dishwasher (Sink Flood), the **back door to the alley** (closed), and a **window over the dish pit** for the throw, landing in the alley beside a mouse hole back in.
- **Centre:** two steel prep tables instead of one island, giving more aisles and more hiding spots underneath. The pot rack hangs over one of them.
- **The chef's routine maps onto the stations:** walk-in → prep table → line → pass → dish pit → dry storage. Idea: the chef **steps into the walk-in** (players can't follow), which opens a natural stealth window.

**Details and clutter (next, owner).** The restaurant greybox is accepted; what remains is planning the details and clutter.
- **Budget at 9×6 parcels (54)** (official *optimize-scene* skill formulas, not measured): ~540,000 triangles, ~10,800 entities, ~115 materials, ~57 textures. Materials and textures are the tight ones, so a **shared texture atlas** (as in the concept art) suits this well.
- **Proposed jobs for clutter** `[agent-proposed, not agreed]`: (1) **cover on the open floor**, so crossing becomes hopping between hiding spots (crates, sacks, a mop bucket, dropped veg); (2) **extra routes** up and across (stacked plates, hanging ladles, a leaning cutting board); (3) **trap props** for each chain (salt shaker, sink plug, flour, cans); (4) **set dressing** for realism and charm that is clearly not interactive (tickets, aprons on hooks, a knife magnet); (5) **landmarks**, one big readable item per zone so beginners can orient.
- **Readability rule for beginners** `[agent-proposed]`: only interactive things glow; dressing stays matte, so clutter never looks pressable.
- **Zone-by-zone clutter draft (agent, awaiting the owner):** [clutter-plan.md](clutter-plan.md). 11 zones, each piece tagged with its job and a priority (P1 needed for play, P2 realism, P3 later traps and polish). About 25 P1 placements; about 120 with P2.

## Build plan (owner)

- **Publish to the owner's own World**, under their Decentraland NAME. No organizer World is needed.
- **Layer traps one at a time:** build one, make it work, add the next, and keep going until time runs out.
- **The last 36 hours are reserved** for bug testing, polish and playtester feedback. **New features stop when that testing window begins.**

## Where we paused

- **Design:** the core game is designed: world, chef routine, stealth and chase, walls and tunnels, traps and scaling, onboarding, ending, sync route.
- Multiplayer Server check: **Passed** (two desktop windows in sync; see decisions.md). Next: the chef brain on the server (sight, chase, catch → grab-and-throw).
- **Chef brain, first pass built (not yet played):** `src/chef/`. The server runs his modes (routine → notice "Hm?" 1.2 s → chase the first human seen → grab → search where he last saw someone else → back to routine; flood slip = a hit). Each client checks whether he can see *it* (floor cone ±40°, 55 m, plus a ray from his eye so cover counts) and reports to the server; the caught player's client plays palm → lift → wind-up → arc out of the dish-pit window onto the alley bin. Known gaps: he walks through furniture (no pathing), only the caught player sees the palm, and trap states are still local to each player. All numbers are first guesses in `src/chef/shared.ts`.
- **Chef brain played (owner): everything worked.** Two fixes followed: he now **carries** the caught player to the dish-pit window (grab → carry → toss) instead of throwing from wherever he caught them, and the alley dumpster got a solid box collider, with the landing moved onto its lid. Neither fix has been played yet.
- **Rigged chef check:** the Referee (Auto-Rig Pro) exports from Blender to a skinned GLB that keeps its rig (68 joints, 4,970 tris, one 1024 texture, 1.4 MB) and plays scripted clips (Idle, Walk, Run, Reach, Throw, Slip); a re-import posed correctly in every clip. He now stands in for the chef at ~28 m (`assets/Models/chef/chef_placeholder.glb`, built by `art/chef/build_placeholder_chef.py`). For the real chef: same rig type, deform-bones-only glTF export with sampling; keep clips in place (the code moves him); name the clips Idle/Walk/Run/Reach/Throw/Slip, or tell the agent the new names. Not yet seen in-world.
- **Sink Flood shared:** the flood's steps now live on the server (`src/traps-server.ts`); a press asks the server, every client draws the same step (`src/traps.ts`), late arrivals snap to the current state, and the server checks the chef against the water itself. This is the pattern for Hot Burner and Pantry Avalanche. Not yet played with two players.
- **Hot Burner built (server-shared, not yet played):** push the salt shaker into his soup → next time he reaches the range he tastes it ("BLECH!! Too SALTY!") and stomps to the walk-in for milk → turn the knob while he's away (the burner glows red) → he comes back carrying the jug, puts his hand down on the hot burner ("YEOWWW!!") = a hit. Back before the knob is on? "Ahh... MUCH better." and the chain resets. A chase interrupts the milk run, and he resumes it afterwards. New placeholder clips: Taste, Burn. `[agent call]` The owner's "spots a human on the stovetop and slams his fist down" bait is left for a later pass.
- **Pantry Avalanche built (server-shared, not yet played):** push each of the four cans to the edge of the top shelf and hoist his flour sack up beside them (any order; each prop glows until done) → next time he stops at dry storage he reaches up ("Where's my FLOUR...? Up THERE?!") → the cans and flour tumble onto his head ("OW! OW! OWWW!! My HEAD!") = a hit; everything goes back after 12 s. New placeholder clips: ReachUp, Bonked. With all three traps in, the first playable's three hits are reachable. The win followed the same day (below).
- **The win built (not yet played):** the server runs the fight: *waiting* → *fight* when the first player is present, with hits needed set from the players present (1 → 3, 2–3 → 4, 4+ → 5; later arrivals don't change it) → *won* at the last hit. After the hit's reaction he walks to the side of the front aisle, hands up ("Alright! ALRIGHT! I give up! The kitchen is YOURS, you little pests!"), and kneels. Each client then lays out the crumb feast in the front aisle (a plate stack, a meatball, bread, tomato, buns...), throws confetti, gathers its player into a ring round the feast, and holds a cinematic group camera shot for ~7 s. A HUD at the top shows CHEF HITS n / needed with pips, then THE KITCHEN IS YOURS!. After 45 s (or if the scene is empty for 60 s mid-fight) everything resets for the next fight. `[agent calls]` feast spot, the camera framing, and the reset times; and if the server can't see players, the first hit starts the fight at the solo number. Not yet: random trap selection per fight (only three traps exist, so all are on).
- **Chef path-finding (not yet played):** he now walks round furniture. `art/chef/build_navgrid.mjs` reads the real scene (every model and collider in main.composite) and marks floor cells where something stands between 4.5 m and 20 m (he steps over the food islands and brushes through towels; tables, counters, racks, crate stacks and the rolling-pin bridge stop him) → `src/chef/navgrid.ts`. The server (`src/chef/nav.ts`) widens that by his 3.5 m body, finds routes with A*, and straightens them; chases re-plan every 0.4 s. His catch reach went from 7 m to 10 m so he can still grab a human off a worktop from the aisle. **Re-run `node art/chef/build_navgrid.mjs` after moving furniture in the Creator Hub.**
- **Also pending:** a retest of the grab-and-throw fixes ([try note](grab-throw-try.md)).
- **Still open, smaller:** the tunnel passage length, whether a pop loses the chasing chef, and the guide NPC's lines and look.
- **To resume:** say "continue our design" or "let's do the server check".
- **Layout work started:** owner's concept art and mockup saved; layout principles proposed (none agreed). **Scale chosen: ~8×, 3×3 parcels**, and traversal ideas added (holes as quick travel, steam updrafts, mousetrap launch pads). **Next:** a walkable greybox of the room at that scale.
- **Scale confirmed (owner): ~16×.** **Restaurant greybox built** (9×6 parcels, 82 pieces; see the greybox note, pass 4). Next, the owner: walk it.
- **Greybox built:** [kitchen-greybox.md](kitchen-greybox.md), with the room, traversal pieces, quick-travel holes and a walking stand-in chef. Not yet played. **Next, the owner:** walk it and note the trouble spots.

- **Onboarding, clock and UI built (not yet played):** a ~28 s per-player cinematic (room tour of the three trap stations, a stand-in chef catching and throwing an NPC out of the dish-pit window, the goal card), a 4:30 server clock with a lose state (the chef gloats, THE CHEF WINS, reset), and a new HUD on the DUCK UI kit (clock, hit pips, trap tracker, danger alert, toasts). See [the plan](onboarding-timer-ui-plan.md).
- **Credits to add on itch:** DUCK UI kit (MIT, stom66); Font Awesome Free fonts (OFL 1.1) if they stay in `assets/fonts/`.

## Open questions

- ~~Which World to deploy to~~ Settled: the owner's own World, under their NAME.
- ~~Solo or team?~~ Settled: a shared chef, solo-winnable (see Player mode).
