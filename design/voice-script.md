# Chef voice script: new lines

Every line the chef says in the game that has no voice clip yet: **19 lines**. They are already in `art/chef/voice/chef_lines.json` (ids below), so the usual pipeline takes them from here:

```
cd art/chef/voice
python speak.py --line burner_explain --line walkin_explain --line flood_explain --line pantry_explain --line oven_explain --line pepper_explain_sneeze --line pepper_explain_pan --line chase_furious_1 --line chase_furious_2 --line switch_target --line reach_in --line reach_miss --line stakeout --line yank --line peek --line fight_start --line search_lost --line oven_mitts_hung --line pepper_mill_again --take 1 2 3
```

Then approve takes in the review tool and run `export_voice.py`, which regenerates `src/chef/voice-lines.ts`. Until a line is exported it shows as a caption with no sound.

To keep the count down, 8 other unvoiced lines were switched to lines that already have a voice and mean the same thing. These are mostly his "back to it" lines after an interruption: "That BURNER..." became the voiced "Now... that BURNER!", and "Must be hearing things..." became "Hm. Must have imagined it.".

**Voice notes.** As before: the French chef, CAPS are emphasis (speak.py turns them into normal words for the model), "..." is a trailing-off beat. Subtitles show the spoken wording, so keep takes close to it. Lengths are a guide for the moment, not a hard limit.

## 1. Hints: thinking out loud (7)

New. He has just put right an early press, or a trap has failed safely, and he stands for about 3 s thinking out loud. **These carry the game's hints**, so the key word must come through clearly (OPEN, FULL, MITTS, HEAD, SNEEZING). Delivery: smug and self-satisfied, talking to himself, not shouting. Under ~4 s each.

| id | Line | When |
|---|---|---|
| `burner_explain` | On? While I am standing RIGHT here? I am not BLIND, pests. | Turned the burner off after someone lit it too early. Hint: wait until he's away. |
| `walkin_explain` | Oh, who turned the thermostat down. That would have been dangerous if I got stuck in there! | Turned the walk-in thermostat back. Hint: shut him in first ("stuck in there"). |
| `flood_explain` | A running tap does nothing with my drain wide OPEN. Silly pests. | Turned the tap off over an empty sink. Hint: plug the drain. |
| `pantry_explain` | Why would I reach up there? My flour tin is FULL. | Pushed the cans back from the shelf edge. Hint: empty his flour tin. |
| `oven_explain` | Without my MITTS I would have burned my PAWS. Good thing they were RIGHT here. | Hanging his mitts back after a safe trip to the oven. Hint: hide the mitts. |
| `pepper_explain_sneeze` | Lucky nothing heavy was hanging over my HEAD just now... | After a sneeze with the pan still hooked. Hint: loosen the pan. A little uneasy, looking up. |
| `pepper_explain_pan` | A swinging pan... good thing I am not SNEEZING under it. | Re-hooking the loose pan when the pepper mill was fine. Hint: rig the pepper. |

## 2. The smarter chef (8)

These came in with the smarter-chef pass and were never voiced.

| id | Line | When | Delivery |
|---|---|---|---|
| `chase_furious_1` | YOU AGAIN?! Come HERE! | Starting a chase once he's furious (after hits or in the last minute). | Exasperated, louder than the normal chase line. |
| `chase_furious_2` | THAT'S IT! No more Monsieur NICE Chef! | Same moment, the alternative. | Snapping, sleeves rolled up. |
| `switch_target` | Bah! Fine! YOU, then! | Gives up on a player he can't reach and turns on one he can. | Quick, irritated pivot. |
| `reach_in` | I SAW you go in there! | Reaching a paw into the mouse hole a player just ran into. | Gleeful, close to the hole. |
| `reach_miss` | Bah! Too DEEP... | His paw comes back empty. | Grumbling, straining. |
| `stakeout` | I will WAIT. You have to come out SOMETIME... | Waiting by the hole. | Low, patient, menacing. Can be slow (~4 s). |
| `yank` | Come HERE, you! | Drags a player out of a shallow hole. | Triumphant tug. |
| `peek` | Hiding in THERE, are we? | Leans down to peer into a hole. | Sing-song, sly. |

## 3. Spotting, searching and fight start (2)

| id | Line | When | Delivery |
|---|---|---|---|
| `fight_start` | Right! Back to WORK... Hm? Why does it smell like HUMANS in here? | The fight starts: he walks out of the walk-in. Everyone hears it. | Brisk start, then a suspicious sniff on "Hm?". About 4-5 s; the longest line here. |
| `search_lost` | Where did you go, you little... | Lost a player mid-chase and heads where they were going. | Muttering, trailing off. |

## 4. Small beats (2)

| id | Line | When | Delivery |
|---|---|---|---|
| `oven_mitts_hung` | There. Where they BELONG. | Hangs the mitts back on the line after fishing them out of the sink. | Prim, final. |
| `pepper_mill_again` | My pepper mill... | Heading back to the mill after being interrupted. | Short, under his breath. |

## Optional: foreshadowing (not in the game yet)

Only if you want them: one line per trap, said once per fight the first time he works that station on his rounds. Players who stop and watch him get the clue. **These aren't wired in**, so record them only if you want me to add them; pick any subset.

| Trap | Line | Where |
|---|---|---|
| Hot Burner | Perfect soup. If it were ever too SALTY, I would need milk from the walk-in... | Stirring at the range |
| Oven Mitts | Never, EVER touch a hot tray without my mitts. | Passing the oven |
| Pepper Sneeze | Careful with the pepper... it always makes me SNEEZE. | Seasoning at the prep table |
| Pantry Avalanche | My flour tin is full... the big sack is way up on the TOP shelf. | Checking the flour tin |
| Walk-in Lock-in | Must keep my walk-in door propped open. That door locks itself, you know. | Passing the walk-in |
| Sink Flood | A plug in the drain and a running tap... a FLOOD waiting to happen. Good thing I am careful. | Passing the dish pit |
