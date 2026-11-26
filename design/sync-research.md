# Research: keeping the shared chef in sync

**Question (owner):** what are Decentraland's best practices for syncing a shared game like this?
**Sources:** the official Decentraland SDK installed skills: `multiplayer-sync` (and its `references/networking-patterns.md`) and `authoritative-server` (and its `references/server-patterns.md`), which cite the engine-team test scenes in `decentraland/sdk7-test-scenes`. Documentation only; nothing here was tested in this project. The installed scene SDK is `@dcl/sdk` 7.33.0 (stable).

## The two official routes

| | Serverless sync (`syncEntity`) | Multiplayer Server (headless, "authoritative") |
|---|---|---|
| How it works | Every player's client may change shared components; the last write wins. | One server in the cloud runs the game logic and is the only writer of shared state. Clients send *intents* ("I pressed the burner"), and the server validates them and updates the state. |
| Setup | Standard SDK. | Switch to the `@dcl/sdk@auth-server` branch (a prerelease tag), plus `"authoritativeMultiplayer": true` in scene.json. Creator Hub: Scene → Settings → Advanced → **Enable Multiplayer Server**. Decentraland hosts the server automatically. |
| Docs' own guidance | Fine for simple shared objects (doors, switches, scoreboards). The docs warn it is "not entirely reliable" when it matters that every player sees the same state change. | Recommended when consistency matters, plus validation and anti-cheat. The server can read every player's real position. |
| State when the kitchen empties | Lost when the last player leaves (it resets). | Lives in the server's memory, with optional Storage for things that must survive restarts. |

## What that means for a shared chef

- **The chef needs one "brain".** If every client ran the chef's AI with serverless sync, they'd fight over where he goes (last write wins). Serverless would need us to **elect one player's client as the chef's host** (for example, the lowest wallet address present, which every client can work out the same way) and **hand over** cleanly when that player leaves. The official skills document no built-in host election; we'd write and test it ourselves. That's the part most likely to break with real latency.
- **The Multiplayer Server is that one brain by design.** It sees all players' positions (needed for "can the chef see you?" and "who did he see first?"), decides his routine, chase and reactions, and is the only writer. That matches what the docs recommend for "everyone must see the same thing".
- **Either way, sync decisions, not every frame.** Share compact facts like "chef: walking to the sink, started at time T", "trap 2: step 1 done", "hits: 2/3", and let each player's client animate the walk and the reactions locally. Don't stream his position every frame (the server also drops a player's messages above 300 per second).
- **Being caught stays personal.** Only a player's own client can move that player (the grab slide, the throw), so the brain tells the caught player's client "you're caught", and that client runs the grab-and-throw we already tested.
- **Use stable IDs** for the fixed shared things (the chef, the game state, each trap). Auto-generated IDs on short-lived shared objects are a documented failure mode.
- **Wait for sync before acting:** a joining player's client waits until it's "synchronized" before sending anything (`isStateSyncronized`, spelled that way in the SDK).

## Recommendation (agent; the owner decides)

**Use the Multiplayer Server**, with the chef's brain, the trap states and the hit counter on the server, and animation plus the personal grab-and-throw on each player's client.

**Why:** it's the officially recommended route when consistency matters, it removes the riskiest custom work (host election and hand-over), and it gives the chef the real player positions his sight and chase need.

**Costs and risks to plan for:**
- It means switching the scene to the `auth-server` SDK branch, a prerelease. Pin it exactly; a plain `npm install` can silently drop back to the stable SDK. Run a two-client smoke test after switching SDK branches: move a cube on the server and confirm both clients see it.
- **Testing needs two players locally:** two desktop windows signed in with *different* accounts (Multi-Instance Preview in Play Options), or desktop plus the Bevy web client.
- **Known issue to watch:** in one local preview, the server sometimes saw players without a position. Log that case explicitly so it doesn't look like "nobody in sight".
- **Server limits** (a one-turn freeze over 10 s or 256 MB of memory kills it for everyone) are far above what one chef needs, if the logic stays per-tick and small.
- **Serverless fallback:** if the server route blocks the week, serverless sync with an elected host is the alternative. It costs more custom code and more risk around players leaving.
