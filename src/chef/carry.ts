// What the chef can carry (ChefState.carrying, set by an errand act's `carry`), and how clients draw it. Plain code.
//   piece: the Creator Hub piece by name
//   hold:  'hip' his left hand by his hip (LEFT_HOLD in ./client.ts); 'palm' his flat right hand (PALM_HOLD, where
//          CarryWalk holds the bucket)
//   copy:  draw a copy of the piece's model in his hand and leave the piece itself alone (its chain draws where it
//          is: hidden while he has it, set down somewhere, smashed...). Without copy the piece itself is moved into
//          his hand and put back where it was when he lets go.
import { MILK_JUG } from '../chains/burner'
import { MOP, PLATES_CARRY, PLATE_STACK } from '../chains/flood'
import { MITTS_CARRY, OVEN_MITTS } from '../chains/oven'

//   grip:  where the hand holds it, from the model's origin (metres): `out` away from his body, `down` from the hand
//          to the origin, `yaw` degrees turned from his facing. Without it the origin sits in his hand.
export type Carried = { piece: string; hold: 'hip' | 'palm'; copy?: boolean; grip?: { out: number; down: number; yaw: number } }
export const CARRIED: Record<string, Carried> = {
  // milk_jug.gltf: origin at its base, 5.3 m tall, handle on +z (to z 2). Held by the handle near its top, handle
  // turned in to his hand (2026-11-24 playtest: "the milk doesn't go into his hand"; it floated above it).
  [MILK_JUG]: { piece: 'Milk Jug', hold: 'hip', grip: { out: 1.7, down: 4.3, yaw: 90 } },
  // its origin is at the grip, head down. Only in clips without his own mop (BONE_PROPS): a chase, TurnKnob...
  [MOP]: { piece: 'Mop', hold: 'hip' },
  [PLATES_CARRY]: { piece: PLATE_STACK, hold: 'palm', copy: true },
  [MITTS_CARRY]: { piece: OVEN_MITTS, hold: 'hip', copy: true } // the chain draws the mitts themselves (hidden while he has them)
}

/** A prop his model carries on a bone of its own, shown (scaled up) only in some clips: the mop on prop_mop
 *  (art/chef/chef_mouse.blend). While the bone shows it the scene piece is hidden; in his other clips while he has it,
 *  the piece is held as CARRIED says; once he has stowed it, the piece shows at home again (./client.ts). Times are
 *  seconds into the clip: frame f is (f - 1) / 24. */
export type BoneProp = {
  carry: string // ChefState.carrying while he has it
  piece: string // the Creator Hub piece
  clips: string[] // clips that show it on the bone (while he has it)
  grab: { clip: string; shownFrom: number } // picking it up: on the bone from this time (the piece stays home till then)
  stow: { clip: string; shownUntil: number } // putting it back: on the bone until this time, then the piece is home
}
export const BONE_PROPS: BoneProp[] = [
  // GrabMop shows it from frame 13, StowMop up to frame 12 (export_mouse_chef.py)
  { carry: MOP, piece: 'Mop', clips: ['Mop', 'MopWalk'], grab: { clip: 'GrabMop', shownFrom: 12 / 24 }, stow: { clip: 'StowMop', shownUntil: 12 / 24 } }
]
/** How to draw a carry value (an unlisted one is taken as a piece name in his left hand). */
export const carriedFor = (carrying: string): Carried | null => (carrying ? CARRIED[carrying] ?? { piece: carrying, hold: 'hip' } : null)
