# Playtest checklist

_Rewritten for the build after the publish: the lobby and vote, the smarter chef, the new mouse-hole reach, trap goals and colours, the storm-out win, the 19 new voice lines and countdowns for late joiners. Everything marked **new** has not been seen in-world yet. Tick a box when it works, write what went wrong next to anything that doesn't, and log bugs at the bottom._

_Run A is the most important. B is the owner's pass. C is a phone. D needs at least one other player._

## Before every session
- [ ] Test the **deployed World** if you can; otherwise restart the preview (close and reopen the scene in the Creator Hub). A half-saved bundle can break the Multiplayer Server: the chef stands still and nothing can be pressed.
- [ ] No other Claude session is editing the scene (any save reloads the preview).
- [ ] Dev skip key is off (`DEV_TOOLS = false` in `src/chef/shared.ts`): pressing 4 in a fight does nothing.
- [ ] If something odd happens, note the time. Server logs: `npm run server-logs` (World) or `[Server]` lines in `%APPDATA%\creator-hub\logs\main.log` (preview). Client: `Player.log` in `%USERPROFILE%\AppData\LocalLow\Decentraland\Explorer`.

---

## Run A: the beginner, cold and timed
Someone who has never seen the game. **Don't explain anything and don't help.** Watch, time it, and note where they hesitate. This tests the "make them think" changes: the tracker shows only each trap's goal and the steps already done.

| Moment | Time | Notes |
|---|---|---|
| Intro finished (or skipped) | | Did they skip? Could they say what the goal is? |
| Found the lobby vote and started the fight | | Did they understand they had to vote? |
| First glowing object pressed | | How did they find it? Did the trap colours mean anything to them? |
| First time spotted (suspicion meter filling) | | Did they notice the meter before he chased? |
| First catch | | Did they understand what happened? |
| Hit 1 | | Which trap? |
| Hit 2 | | |
| Hit 3: win, or the clock ran out | | Total under 5:00 from the vote? |

- [ ] Did they read the tracker (each trap's goal) on their own?
- [ ] Did they link a trap's steps, or press things at random? Did the orb trail and rising chime after a step help?
- [ ] Did they set something off too early, and did the chef's "thinking out loud" line make them try a different order?
- [ ] Did they use a mouse hole to hide, or a pipe to travel?
- [ ] Where did they get stuck for more than 20 s? (place, and what they were trying)
- [ ] Afterwards ask: "What was the game about?" and "What was the most fun bit?"

## Run B: owner's systematic pass (desktop)

### Start, intro, lobby and the clock
- [ ] Title card → START → the intro cinematic: soup, "Hm?", "GOTCHA!", the stand-in caught and thrown, "And STAY OUT!". All chef lines have voice and lip sync.
- [ ] Skipping the intro works.
- [ ] Lobby: the chef is away and the kitchen is free to explore; traps are locked (pressing one says so).
- [ ] Vote button on the lobby panel: solo, the fight starts 5 s after you vote.
- [ ] **New:** the fight opens with "Right! Back to WORK... why does it smell like HUMANS in here?" (voiced) as he walks out of the walk-in.
- [ ] The clock starts at 4:30 and turns red under 1:00.
- [ ] Solo: 4 traps on, 3 hits needed (the tracker lists 4). Replay twice: a different set comes up at least once.
- [ ] Lose: let the clock run out. He gloats "TIME'S UP! This kitchen is MINE!" (voiced), THE CHEF WINS with a countdown, then back to the lobby with nobody moved.

### Chef: spotting, chase, catch
- [ ] The suspicion meter on the HUD fills faster when you're close, dead ahead or flying, slower when crouching; it reads clearly before he chases.
- [ ] He glances over his shoulder at his stations; hiding behind cover breaks his sight.
- [ ] A noisy trap step makes him come and look.
- [ ] Lose him mid-chase: he heads to where you were going ("Where did you go, you little...", voiced).
- [ ] Catch: bucket over you, carried to the dish-pit window, thrown, land on the dumpster. Camera: follow → fly-out → home.
- [ ] Caught on a worktop and on the floor: both grabs look right. **New-ish:** on a worktop too far in, he stretches (GrabStretch) and takes you off it.
- [ ] After a catch you can walk back in within ~15 s and trap progress is kept.
- [ ] He gets angrier: after each hit and in the last minute he's faster and spots you sooner; the furious chase lines play ("YOU AGAIN?!", "No more Monsieur NICE Chef!").
- [ ] He walks round furniture and never gets stuck on his rounds or detours.

### Chef reaching into holes (new animations)
- [ ] Get chased, then run into a **floor hole** he can reach while he sees you. He says "I SAW you go in there!", stands side-on, bends right down with one eye at the hole, sniffs, then pushes his paw in.
- [ ] From inside the nook: his eye fills the opening during the look. Nothing but his paw and wrist comes through the wall.
- [ ] Within ~3.5 m of the mouth you're dragged out ("Come HERE, you!") and caught; he faces the right way while he pulls.
- [ ] Deeper in, or down a pipe: his paw comes back empty ("Bah! Too DEEP..."), then he waits by the hole ("I will WAIT...") and leaves after a few seconds.
- [ ] **Pass Shelf tin:** he leans over the counter edge with both paws on it, peeks, then reaches over the top. His belly doesn't go through the counter.
- [ ] The alley hole and the Line Shelf tin are out of his reach (he gives up, or goes for someone else: "Bah! Fine! YOU, then!").

### Each trap: happy path, one early press, and the clean-up after it hits
Each trap has its own colour on its glow and next to its name in the tracker. Only presses that would work now glow.

| Trap | Happy path hits | Early press: he fixes it and thinks out loud (voiced) | Clean-up after the hit | Notes |
|---|---|---|---|---|
| **Hot Burner**: salt the soup → he tastes, goes for milk → turn the knob → he burns his hand | [ ] | [ ] knob first: "On? While I am standing RIGHT here?..." | [ ] | |
| **Walk-in Lock-in**: kick the wedge → milk run, door slams → thermostat to cold → he bursts out frozen | [ ] | [ ] thermostat first: "Oh, who turned the thermostat down..." | [ ] | |
| **Sink Flood**: carry the plug to the sink → tap on → overflow → he slips | [ ] | [ ] tap without the plug: "A running tap does nothing with my drain wide OPEN" | [ ] | |
| **Oven Mitts**: mitts into the sink → wind the timer (left of the oven) → he grabs the tray bare-handed | [ ] | [ ] timer with mitts there: "Without my MITTS I would have burned my PAWS..." | [ ] mitts hung back: "There. Where they BELONG." | |
| **Pepper Sneeze**: unhook the pan + loosen the mill lid → sneeze, the pan drops | [ ] | [ ] lid only: "Lucky nothing heavy was hanging over my HEAD..." / pan only: "...good thing I am not SNEEZING under it" | [ ] | |
| **Pantry Avalanche**: empty the flour tin + cans to the edge + sack up top → he reaches up | [ ] | [ ] cans with a full tin: "Why would I reach up there? My flour tin is FULL." | [ ] | |

- [ ] **New:** each done step plays a chime that rises a note per step, sends a trail of orbs in the trap's colour to the next prop, and shows a "TRAP: step" toast.
- [ ] **New:** armed tells: cans at the shelf edge teeter, the loose pepper lid puffs pepper every few seconds, the walk-in door drifts once the wedge is out.
- [ ] The tracker shows each trap's goal, then only the steps done (struck through), never the steps to come.
- [ ] Hover text on a prop says what a press does; a press that does nothing says why.
- [ ] Once a trap has paid, it shows "wise to this one" and can't be repeated.

### Sink plug carry
- [ ] The plug sits on your head while carried; the arms-up pose plays; the "Carrying the sink plug - F puts it back" hint shows.
- [ ] F puts it down and it goes home. Caught while carrying: it goes home.
- [ ] Crouching and towel climbing while carrying hand over cleanly.

### Lures (Blender, Radio, Service Bell, Order Tickets)
- [ ] Each glows warm white, switches on and pulls him over; the DISTRACTIONS list updates.
- [ ] Order tickets at eye level on the pass counter; another ticket swaps a pinned order.
- [ ] Use three lures quickly: he's had ENOUGH and ignores them all for a while; the hover counts down.
- [ ] Using a lure to open a window for a trap actually helps.

### Getting around
- [ ] Both mousetrap launch pads fire and land you somewhere safe.
- [ ] Steam over the stockpot and the dishwasher lifts you while gliding.
- [ ] Every mouse hole → nook → pipe → the right far nook; back out through the lit mouth.
- [ ] Every towel: grab from both faces, climb, hang, climb down, jump off, pull over at the top.
- [ ] Crouch: hold Ctrl, or key 1 toggles; speed drops.
- [ ] Walk-in strip curtain shows while the door is open, hides when it's shut.

### Win
- [ ] Last hit: frozen, push-in on the hit, cut to him at the back of the room.
- [ ] He storms to the dining doors, "Alright! ALRIGHT! I give up!..." (voiced, heard clearly), shoulders through; the doors swing and flap shut, black inside.
- [ ] Feast and confetti in front of the doors, THE KITCHEN IS YOURS! with "Back to the lobby in N", then the lobby.
- [ ] Leaving the scene empty for 60 s mid-fight resets it.

### Roof easter egg
- [ ] Parkour up from the alley; invisible edge walls stop you leaving the scene.
- [ ] Mecha Pigeon wakes and tracks you; E makes it talk.
- [ ] Vent fan: E drops the camera into the hood to watch the chef; E / F / jump gets you out.
- [ ] Diary opens, pages turn, closes.
- [ ] Flag makes you a ROOF RAT (plate over your nametag).

### Sound and presentation
- [ ] **New:** the 19 new chef lines play with sound, not captions only, and lip sync matches. Captions show what he says.
- [ ] Music, SFX and voices are balanced; nothing too loud or clipped.
- [ ] The radio's song changes for you only when you use its body.
- [ ] HUD: clock, hit pips, suspicion meter, tracker, toasts and lobby panel all read clearly and don't overlap at small window sizes.
- [ ] Frame rate OK near the chef, in the steam, and during the confetti.
- [ ] The World's cover art shows in the Places listing.

## Run C: phone (Decentraland mobile app)
_Decide afterwards whether to support phones or say "desktop recommended" on itch._
- [ ] Loads; the intro plays and can be skipped; the vote button works.
- [ ] Pressing glowing objects works with the action button.
- [ ] Crouch button shows and toggles; the F button shows only while carrying the plug.
- [ ] Towels, pads, steam and the catch/throw all work.
- [ ] The HUD fits the screen (tracker not cut off).
- [ ] Armed tells: on mobile the teetering cans and drifting door just lean once (expected).
- [ ] Frame rate is playable.

## Run D: multiplayer (2+ players)
- [ ] 2–3 players: 5 traps on, 4 hits needed. 4+: all 6 on, 5 hits.
- [ ] Vote: everyone votes = 5 s; at least half = 30 s; fewer = no countdown. Someone still in the intro holds the start up to 30 s.
- [ ] **New:** a late joiner mid-fight sees the trap states, clock and hits, and real countdowns (not "...") on a resetting trap, the ticking oven and a cooling lure.
- [ ] Two players work on different traps at once; both pay. Each sees the other's step toasts and orb trails.
- [ ] Player A is caught: player B sees the bucket carry and throw.
- [ ] He gives up on a player out of reach and goes for one he can catch.
- [ ] Player B sees a reach-in on player A's hole, and the drag-out.
- [ ] Player B sees the plug on player A's head above the nametag.
- [ ] Win and lose cinematics and the return to the lobby happen for everyone at once.
- [ ] ROOF RAT plate is seen by the other player. Voice chat works.

---

## Bug log
| # | Run | What happened | Where / when | How often | Fixed? |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
