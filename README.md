# Kitchen Pests

A five-minute boss fight for Decentraland, made for the [Game Over 2026](https://itch.io/jam/game-over-2026) jam.

**Play it:** [rgl5.dcl.eth](https://decentraland.org/play/?realm=rgl5.dcl.eth) in Decentraland · **Jam page:** [searanger.itch.io/kitchen-pests](https://searanger.itch.io/kitchen-pests)

In this kitchen the humans are the vermin. You're a tiny human in a giant restaurant kitchen run by a mouse chef, and he wants you gone. Sneak around behind his back, rig his own kitchen against him one mischief chain at a time, and make him give up before the clock runs out. If he spots you he chases you; if he catches you, he slams a bucket over you and throws you out of the window.

Play it solo or with friends: everyone in the kitchen fights the same chef. More players switch on more traps, and the chef takes more hits to beat.

## How to play

| Action | PC | Phone |
|---|---|---|
| Move | WASD | Joystick |
| Jump / glide (press again in the air) | Space | Jump button |
| Use a glowing object | E | Action button |
| Put down what you're carrying | F | F button (shown while carrying) |
| Crouch / sneak | Hold Ctrl, or press 1 to toggle | Crouch button |
| Climb a hanging towel | Walk into it holding W, then W up / S down, Space to jump off | Same, with the joystick |

- Glowing things can be used. Hover over one to see what it does.
- The panel on the right lists the traps and what's still to do for each one.
- Stay out of the chef's sight. If he chases you, duck into a mouse hole.
- Mouse holes lead into small nooks with pipes that take you across the kitchen.
- Steam lifts you while you glide, and the mousetraps launch you across the room.

## Running it locally

With the [Creator Hub](https://decentraland.org/download/creator-hub): import this folder in the **Scenes** tab and press **Preview**.

From the command line:

```
npm install
npm run start
```

The scene uses Decentraland's authoritative Multiplayer Server (the `@dcl/sdk` auth-server build pinned in `package.json`). The chef's brain, the trap chains and the fight clock run on the server (`src/chef/server.ts`, `src/traps-server.ts`); each player's client draws and animates them.

## Project layout

- `src/index.ts`: entry point; traversal pieces (launch pads, dumpster)
- `src/chef/`: the chef's brain (server), drawing, sight and the catch (client), voice lines, the ending
- `src/chains/`: each trap chain as data (`<id>.ts`) plus its visuals (`<id>.draw.ts`); lures in `lures.ts`
- `src/burrows.ts`, `towels.ts`, `updraft.ts`, `crouch.ts`, `carried.ts`: mouse holes, climbing, steam, sneaking, carrying
- `src/cinematic.ts`, `intro.ts`, `ui.tsx`: the intro, the start flow and the HUD
- `assets/scene/main.composite`: the kitchen layout (edited in the Creator Hub)
- `design/`: the game design document and decision log

## Credits

### Tools
- [Decentraland SDK7](https://docs.decentraland.org) and the [Creator Hub](https://decentraland.org/download/creator-hub), with the authoritative Multiplayer Server
- [Blender](https://www.blender.org): the kitchen kit, the mouse chef, the pest, emotes and animation
- [Adobe Substance 3D Painter](https://www.adobe.com/products/substance3d/apps/painter.html): texturing the chef and the Mecha Pigeon
- [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync): the chef's mouth shapes

### AI tools
- [Claude Code](https://claude.com/claude-code) (Anthropic): coding, design notes and pipeline scripts, and Blender modelling through the Blender MCP
- [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) (Alibaba Qwen): the chef's and narrator's voices (voice design and cloning, run locally)
- [Stable Audio](https://stableaudio.com) 3 (Stability AI): the music themes and sound effects
- ChatGPT image generation (OpenAI): the cover art, logo and UI art (icons, buttons, lettering)
- [Tripo](https://www.tripo3d.ai): the base mesh of the Mecha Pigeon, then retopologised in Blender and textured in Substance Painter

### Third-party assets
- [DUCK UI component kit](https://github.com/stom66/dcl-ui-component-kit) by stom66 (MIT)
- [Font Awesome Free](https://fontawesome.com) fonts (SIL OFL 1.1)

## License

MIT, see [LICENSE](LICENSE). Third-party parts keep their own licenses.
