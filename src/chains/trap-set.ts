// The trap set (owner-approved table in design/decisions.md): at the start of each fight the server picks
// a random set of chains by the player count at that moment; chains left out are off for the fight (no glow, presses
// ignored, props inert, not listed). With WISE_UP every chain pays one hit per fight, so each row keeps at least one
// spare chain: hits <= on - 1. Lures are always on. Plain code, no engine imports, so the simulation runs exactly this.

export type TrapRow = { minPlayers: number; on: number; hits: number }
/** Players at the fight's start -> chains on and hits to win. First matching row wins (most players first). */
export const TRAP_TABLE: TrapRow[] = [
  { minPlayers: 4, on: 6, hits: 5 },
  { minPlayers: 2, on: 5, hits: 4 },
  { minPlayers: 1, on: 4, hits: 3 }
]

export function trapRow(players: number): TrapRow {
  return TRAP_TABLE.find((r) => players >= r.minPlayers) ?? TRAP_TABLE[TRAP_TABLE.length - 1]
}

/** Every allowed set of `count` chains (a chain that needs another is only picked with it), in a stable order. */
export function trapSets(defs: { id: string; needs?: string[] }[], count: number): string[][] {
  const ids = defs.map((d) => d.id)
  const n = Math.min(count, ids.length)
  const out: string[][] = []
  const pick = (from: number, chosen: string[]) => {
    if (chosen.length === n) {
      const ok = defs.every((d) => !chosen.includes(d.id) || (d.needs ?? []).every((x) => chosen.includes(x)))
      if (ok) out.push([...chosen])
      return
    }
    for (let i = from; i < ids.length; i++) pick(i + 1, [...chosen, ids[i]])
  }
  pick(0, [])
  return out
}

/** A random allowed set of `count` chains (uniform over the allowed sets). rand: a [0, 1) source. */
export function pickTrapSet(defs: { id: string; needs?: string[] }[], count: number, rand: () => number): string[] {
  const sets = trapSets(defs, count)
  if (!sets.length) return defs.map((d) => d.id) // nothing fits the rule (can't happen with the shipped chains): all on
  return sets[Math.min(sets.length - 1, Math.floor(rand() * sets.length))]
}
