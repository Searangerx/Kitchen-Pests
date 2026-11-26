// The mouse holes as the chef's brain sees them (2026-11-24): where each mouth is and which way it faces, so he can
// reach into one he saw a player run into (./brain.ts REACH_IN). Plain code, no engine imports (the simulations run
// it). Positions copied from the 'Hole ...' entities in assets/scene/main.composite; normals and exit distances from
// HOLES in ../burrows.ts. Keep in step with both if a hole moves.
// x, y, z: the hole entity (the mouth plane; a player's depth in its nook is measured from here, inward). nx, nz: the
// way the mouth faces, into the kitchen. out: how far in front of it a player stands coming out (../burrows.ts).
export type HoleMouth = { name: string; x: number; y: number; z: number; nx: number; nz: number; out: number }

export const HOLE_MOUTHS: HoleMouth[] = [
  { name: 'Hole Front', x: 70, y: 0.2, z: 11.68, nx: 0, nz: 1, out: 2.5 },
  { name: 'Hole Corner', x: 31, y: 0.2, z: 11.68, nx: 0, nz: 1, out: 2.5 },
  { name: 'Hole Back', x: 28, y: 0.2, z: 81.92, nx: 0, nz: -1, out: 2.5 },
  { name: 'Hole Back Right', x: 100, y: 0.2, z: 81.92, nx: 0, nz: -1, out: 2.5 },
  { name: 'Hole Left', x: 11.68, y: 0.2, z: 34.25, nx: 1, nz: 0, out: 2.5 },
  { name: 'Hole Right', x: 116.32, y: 0.2, z: 34, nx: -1, nz: 0, out: 2.5 },
  { name: 'Hole Alley', x: 134.68, y: 0.2, z: 17.5, nx: 1, nz: 0, out: 2.5 }, // outside: he can't get there
  { name: 'Hole Pass Shelf', x: 25.45, y: 14.4, z: 8.68, nx: 0, nz: 1, out: 2.5 }, // the red tin on the pass
  { name: 'Hole Line Shelf', x: 21.58, y: 33.25, z: 91.4, nx: 1, nz: 0, out: 1.2 } // the blue tin: too high for him
]

export const holeMouth = (name: string) => HOLE_MOUTHS.find((h) => h.name === name)

/** Where a player is put coming out of a hole (its front), feet height included. */
export const holeFront = (h: HoleMouth) => ({ x: h.x + h.nx * h.out, y: h.y, z: h.z + h.nz * h.out })
