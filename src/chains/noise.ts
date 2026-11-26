// Noisy trap steps (2026-11-24): some presses make a sound the chef can hear. If he's on his rounds and it's within
// earshot, he turns toward it and goes to look (../chef/brain.ts hear, HEAR). Quiet presses (the salt, the plug, the
// mitts, the flour) stay quiet, so careful play still works; lures are noisy on purpose and handled by ./lures.ts.
// Plain code (the simulations load it). Value: how far away he hears it, in metres (the kitchen is 128 x 96).
import { PANTRY_CANS } from './pantry'
import { HOOK_PAN } from './pepper'
import { DIAL } from './walkin'

export const NOISY: Record<string, number> = {
  'Dish Tap': 50, // water drumming into the sink
  'Burner Knob': 35, // the click and whoomph of the gas
  [HOOK_PAN]: 45, // a pan clanking on its hook
  [DIAL]: 30, // the walk-in compressor kicking up
  ...Object.fromEntries(PANTRY_CANS.map((can) => [can, 45])) // tins scraping along a metal shelf
}
