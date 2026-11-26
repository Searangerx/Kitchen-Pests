// Every trap chain, in tracker order. Each one gets a synced ChainState entity (../chef/shared.ts) on its syncId.
// Order matters twice: the tracker lists them like this, and when two chains want the same station (ChainDef.stops)
// the earlier one goes first (Pepper Sneeze before the Pantry Avalanche at the prep table).
import { burner } from './burner'
import { walkin } from './walkin'
import { flood } from './flood'
import { oven } from './oven'
import { pepper } from './pepper'
import { pantry } from './pantry'
import type { ChainDef, ChainView, Line, Press } from './types'

export const CHAINS: ChainDef[] = [burner, walkin, flood, oven, pepper, pantry]

export const chainFor = (id: string) => CHAINS.find((c) => c.id === id)

/** Another chain's view, by id (the server's rules, or a client's synced ChainStates). */
export type ViewOf = (id: string) => ChainView | undefined

/** A chain before anyone's touched it. */
export const freshView = (def: ChainDef): ChainView => ({ step: def.steps[0], flags: 0, mess: '', wise: false, off: false, holder: '' })

/** Wise to this chain, but it still runs for a chain that goes through it (ChainDef.servesWhenWise). */
export function servesNow(def: ChainDef, s: ChainView, other?: ViewOf) {
  if (!s.wise || s.off || !def.servesWhenWise || !other) return false
  return def.servesWhenWise.chains.some((id) => {
    const o = other(id)
    return !!o && !o.off && !o.wise
  })
}

/** On, and either not wise yet or still serving another chain: its stops, timers and summons run. */
export const chainLive = (def: ChainDef, s: ChainView, other?: ViewOf) => !s.off && (!s.wise || servesNow(def, s, other))

/** Hand-carried props: picking one up needs nobody to be holding it; a holder's press needs the player carrying it. */
const mayPress = (p: Press, s: ChainView, who?: string) => (p.take ? !s.holder : p.by === 'holder' ? !!s.holder && s.holder === who : true)

/** The right-order press a prop would make right now, if any (it glows, and its hover says what it does).
 *  who: the wallet (lower case) of the player pressing or looking; only presses on a carried prop care. */
export function nextPress(def: ChainDef, prop: string, s: ChainView, other?: ViewOf, who?: string) {
  if (s.off) return undefined
  if (s.wise && !(servesNow(def, s, other) && def.servesWhenWise!.props.includes(prop))) return undefined
  return def.presses.find((p) => p.prop === prop && p.when(s) && mayPress(p, s, who))
}

// ---- The tracker panel's layout (../ui.tsx draws it; plain here so the simulation measures the same thing) ----
// It starts 120 px from the top and must end above 720 px on the smallest screen: at most 600 tall. Chains off this
// fight aren't listed, one he's wise to is a single line, an active one is its name plus its hints, DISTRACTIONS one
// line per lure. If three hints per chain won't fit (5-6 chains on), every chain shows its two most urgent, and if
// two won't fit either, just the most urgent one. Line heights grew for 16-17 px text in the 2026-11-24 UI pass.
// chrome: the clipboard's padding inside its frame (40 + 34) plus the TRAPS header (30) and a little slack.
export const TRACKER = { maxHeight: 600, chrome: 108, gap: 4, title: 26, line: 23, luresHead: 32 }

/** At most `max` hints, most urgent first (the 'now' line, then what's still to do, then what's done), in order. */
export function fitHints(lines: Line[], max: number): Line[] {
  if (lines.length <= max) return lines
  const rank = (l: Line) => (l.now ? 0 : !l.done ? 1 : 2)
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.l)
}

/** How many hints each active chain gets, and the panel's height then. */
export function trackerLayout(chains: { wise: boolean; lines: Line[] }[], lures: number) {
  const T = TRACKER
  const height = (max: number) =>
    T.chrome +
    chains.reduce((h, c) => h + T.gap + (c.wise ? T.line : T.title + Math.min(max, c.lines.length) * T.line), 0) +
    (lures ? T.luresHead + lures * T.line : 0)
  const max = height(3) <= T.maxHeight ? 3 : height(2) <= T.maxHeight ? 2 : 1
  return { max, height: height(max) }
}

/** Hint and status texts may say "{left}" where a countdown belongs ("Resetting{left}"): it becomes " in 7s" when the
 *  client knows the time left on the chain's current step, else "...". */
export const LEFT = '{left}'
export function fillLeft(text: string, left?: number) {
  return text.indexOf(LEFT) < 0 ? text : text.split(LEFT).join(left !== undefined ? ` in ${Math.max(0, Math.ceil(left))}s` : '...')
}

/** Hover text for a prop: what pressing it does, or what state it's in. left: seconds left on the step, if known. */
export function hoverFor(def: ChainDef, prop: string, s: ChainView, other?: ViewOf, left?: number, who?: string) {
  return fillLeft(hoverText(def, prop, s, other, who), left)
}
function hoverText(def: ChainDef, prop: string, s: ChainView, other?: ViewOf, who?: string) {
  const next = nextPress(def, prop, s, other, who)
  if (next) return s.wise ? def.servesWhenWise?.hover ?? next.hover : next.hover
  if (s.off) return 'Not part of this fight'
  if (s.wise) return servesNow(def, s, other) && def.servesWhenWise!.props.includes(prop) ? def.status?.(prop, s, who) ?? "He's wise to this one" : "He's wise to this one"
  return def.status?.(prop, s, who) ?? def.presses.find((p) => p.prop === prop)?.hover ?? ''
}

/** Why a press on this prop would do nothing right now, or '' if it would do something (a right-order press, or a
 *  wrong one that leaves a mess). Client-side guess for instant feedback; the server still decides. */
export function refusal(def: ChainDef, prop: string, s: ChainView, other?: ViewOf, who?: string) {
  if (s.off) return 'Not part of this fight'
  if (nextPress(def, prop, s, other, who)) return ''
  if (s.wise) return `He's wise to the ${def.title} now`
  const wrong = def.wrong.find((w) => w.prop === prop && w.when(s) && (!s.mess || (s.mess === w.mess && ((w.flag ?? 0) & ~s.flags) !== 0)))
  if (wrong) return ''
  const status = def.status?.(prop, s, who)
  return status ? `Nothing to do: ${status.charAt(0).toLowerCase()}${status.slice(1)}` : 'Nothing to do there right now'
}
