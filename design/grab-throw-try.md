# Exploratory try: chef grab-and-throw

**What we're trying (owner request):** see how the staged "chef grabs you and throws you out the window" looks and feels in the real Decentraland client. This is exploration only: no metric, no verdict.

**Build boundary:** a grey-box room in the Test Scene, now 2×2 parcels (32×32 m, owner's choice).
- A kitchen (x 0–20) and an outside wall at x = 20 with a window (z 12–20, y 3–7) and a low mouse hole (z 25–27).
- A garden outside (x 20–32) with a "lettuce bin" landing spot.
- A primitive chef (body and head) plus a code-driven hand.
- A red floor pad in front of the chef: stepping on it gets you caught.

**Sequence:** controls freeze → the hand reaches to you → you slide up into the hand → wind-up → throw → you land outside → controls come back → you walk back in through the mouse hole.

**Two throw styles, alternating on each catch** (a sign above the chef shows which one is next):
- **PUSH:** a one-shot launch push toward the window. Its strength is a first guess to tune together.
- **ARC:** a scripted slide through points along an arc, out the window to the bin.

**Faked or left out:** chef sight, the chase, art, sound, the flailing emote, other players, phones.

## Build log

- scene resized to 2×2 parcels; spawn point at x 3–5, z 14–18, facing the chef.
- the grey-box room was placed through the Creator Hub (walls with a window and a mouse hole, chef body, head and hat, red catch pad, lettuce bin, two signs), and the editor screenshot was checked.
- `src/index.ts` adds the code-driven palm the player stands on while held, the "Next throw" sign, and the catch sequence. Throw style alternates PUSH / ARC on each catch. First-guess push strength: 45. The type-check passes.
- The palm is a flat box with a collider, so the player *stands* in it while it lifts (moving-platform riding). Otherwise the player would fall during the hold, because `movePlayerTo` only places them.

## Smoke

- in-world smoke **not done**. `launch_preview` opened the Explorer, but its automation server never answered (probably still on the sign-in screen), and the dev server stopped. Only the editor geometry and the type-check are verified; the sequence itself is unseen.
- two more launches, each after confirming the Explorer had exited (the owner was signed in for the last one). Both returned "MCP server never answered (fetch failed)", and the Creator Hub log showed nothing about it. Cause unknown; I stopped retrying. **Next:** the owner tests manually with Creator Hub's Play button. Agent-driven in-world checks remain unavailable for now.

## Observations

**Pass 1, owner, desktop Explorer via Creator Hub Play** (owner's report):
- It works: the palm picked the player up and threw them out the window.
- Sometimes the player was thrown **over the wall** instead of through the window. That wasn't intended. Agent reading: probably the PUSH style, since its launch is a fixed push from wherever the player sits in the palm, while ARC follows fixed points through the window. Unconfirmed.
- **Glitch:** jumping onto the red pad to get caught makes the grab fail most of the time.
- **Glitch:** landing right on the edge of the pad can also make the grab fail.

**Agent diagnosis (from the code, not observed):**
- The catch fired while the player was still in the air.
- The palm reached to wherever the player stood, so near the chef's side of the pad it overlapped the chef's body.
- Nothing checked that the player actually ended up in the palm.

## Changes for pass 2

- The catch only fires once the player has stood **on the ground** on the pad for 0.25 s, so jumping in no longer triggers it mid-air.
- The palm always goes to the **same fixed spot** on the pad, clear of the chef's body, and the player is slid onto it. The result no longer depends on where they stepped in.
- After the slide, it **checks the player is really in the palm**: one retry, and if that fails the hand cancels cleanly and the player is freed (logged).
- If the player falls out while being lifted, the sequence cancels cleanly instead of throwing an empty hand.
- PUSH: the launch happens **before** the hand's forward thrust, so the moving palm no longer adds speed. The launch is also flatter (up-component 0.5 → 0.32). The strength is unchanged at 45 (a guess).

## Paused

The owner chose to return to design before retesting. The pass-2 changes are built and type-checked but **not yet played**. **Next (owner's call, whenever they choose):** retest pass 2, trying to break the catch again and checking that the PUSH goes through the window.

**What this try has shown so far:** the staged grab-and-throw works in the desktop Explorer: the palm lifts the player and throws them out the window. This is owner-reported and covers only that sequence. Feel, phones, other players and the bug fixes are still unknown.
