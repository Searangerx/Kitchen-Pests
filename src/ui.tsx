// Screen UI on the DUCK kit (@stom66/dcl-ui-component-kit, MIT) (onboarding plan steps 2, 3, 6).
// Layers, bottom to top:
//   hud      - the fight clock (pulses under a minute, shakes under 10 s) and the hit pips (bounce when one lands)
//   tracker  - each trap chain and what it needs next, from the shared ChainStates (hints in ./chains/), then
//              DISTRACTIONS: the lures in the scene and whether each is ready, going or resting (./chains/lures.ts)
//   alert    - red edge + "HE SEES YOU! HIDE!" when the chef is after ME
//   end      - THE KITCHEN IS YOURS! / THE CHEF WINS! / NEXT FIGHT IN n
//   cinema   - the intro's letterbox bars, captions, SKIP, and the goal card
//   toasts   - hits (big, with the chain's reaction), throws, time warnings; NOW PLAYING (bottom left) when the Kitchen
//              Radio changes station; "can't do that" one-liners (top) for refused presses (../traps.ts onPressRefused)
//   flash    - a brief gold edge when a hit lands
//   fade     - black fade that hides the mouse-hole teleports (./burrows.ts)
//   caption  - the chef's current line (ChefState.says) under the toasts, bottom centre: "CHEF: ...", fades out
// Everything reads the shared ChefState / ChainStates that the Multiplayer Server writes, plus ./intro and ./cinematic.
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import {
  SetupUiComponentKit,
  Layer,
  ZoneType,
  Background,
  Row,
  Column,
  Text,
  Pulse,
  Shake,
  Bounce,
  showToast,
  toastHostLayer
} from '@stom66/dcl-ui-component-kit'
import { CHEF_VOICE } from './chef/voice-lines'
import { ChefState, ChainState, FIGHT } from './chef/shared'
import { CHAINS, chainFor, servesNow, fitHints, trackerLayout, TRACKER, fillLeft } from './chains'
import type { Line } from './chains/types'
import { LURES, lureLine, RADIO_STATIONS, stationOf } from './chains/lures'
import { lureCoolLeft, chainStepLeft, onPressRefused } from './traps'
import { carriedByMe } from './carried'
import { shownStation, onSongPicked } from './radio-choice'
import { onStepLanded } from './trap-progress'
import type { ChainDef } from './chains/types'
import { isMobile } from '@dcl/sdk/platform'
import { intro, hasVoted, voteToStart } from './intro'
import { cine, skipCinematic, closeGoalCard } from './cinematic'
import { victory } from './chef/ending'
import { tunnelFade } from './burrows'
import { roof, roofHooks, diaryTurn, diaryClose } from './roof'
import { DIARY } from './roof-diary'

// ---- Look ----
const GOLD = Color4.create(1, 0.78, 0.2, 1)
const PANEL = Color4.create(0.08, 0.06, 0.05, 0.72)
const BORDER = Color4.create(1, 0.78, 0.2, 0.6)
const DANGER = Color4.create(1, 0.3, 0.25, 1)
const WARN = Color4.create(1, 0.85, 0.2, 1)
const WHITE = Color4.White()
const BLACK = Color4.Black()
// The clock bar: timer bar (banner_s) with the stopwatch over its left end; `face` is the dial's radius on the
// 88 x 110 stopwatch (dial centre at 50% across, 58.7% down in the art).
const HUD = { height: 76, padLeft: 58, clock: 150, pip: 46, pipGap: 6, watch: { width: 88, height: 110, face: 31 } }
const LOW_TIME = 60 // the clock turns red and pulses
const PANIC_TIME = 10 // ...and shakes
// Polish pass (unseen in-world)
// his line, under the toast dock (bottom 23%). One line up to ~`oneLine` characters, else two (the scene can't measure
// text, so this is an estimate at 24 px: ~12 px a character in the ~840 px text box).
// In the speech bubble (bubble.png, the hat on its top-left corner says who's talking): `pad` keeps the text off the
// hat, the frame and the tail. bottom 8%: the bubble is taller than the old bar and must stay under the toast dock.
const CAPTION = { seconds: 4, fade: 1, bottom: '8%' as const, width: 1000, height: 116, twoLines: 146, oneLine: 64, fontSize: 24, pad: { left: 88, right: 44, top: 42, bottom: 32 } }
const HIT_FLASH = { seconds: 0.7, edge: 26, alpha: 0.8 } // gold screen edge when a hit lands (one per hit: well under 3 a second)
const HIT_TOAST = { seconds: 3.5, width: 820 }
const REFUSE_TOAST = { seconds: 2, every: 1.2, repeatAfter: 4, width: 660, height: 58, fontSize: 20 } // rate-limited: one per `every` s, the same line not again for `repeatAfter` s

// ---- Shared reads ----
function one<T>(component: { getOrNull: (e: any) => T | null }, list: Iterable<[any, ...any[]]>): T | null {
  for (const [e] of list) return component.getOrNull(e)
  return null
}
const chefState = () => one(ChefState, engine.getEntitiesWith(ChefState))
function chainStates() {
  const byId = new Map<string, { step: string; flags: number; mess: string; wise: boolean; off: boolean; holder: string }>()
  for (const [, s] of engine.getEntitiesWith(ChainState)) byId.set(s.id, s)
  return byId
}

let me = ''
const myAddress = () => {
  if (!me) me = (getPlayer()?.userId ?? '').toLowerCase()
  return me
}

function mmss(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const inFight = () => !intro.active && !cine.playing

// ---- Kitchen art (2026-11-24): assets/images/ui, from Kitchen_Pests_UI_Pack, resized to the size it's drawn at.
// Nine-slice corners draw at (slice fraction x texture px), so each panel texture is scaled for its on-screen size:
// clipboard 1/3, speech bubble 0.2, timer bar 0.2 (banner_s, ~60-90 px tall) and 0.4 (banner_l, ~150-180 px tall),
// buttons 0.3. Decorations stay inside the corner cells (the phone app tiles edge and centre cells).
const ART = 'assets/images/ui/'
const SLICES = {
  clipboard: { top: 0.22, bottom: 0.24, left: 0.31, right: 0.18 }, // gingham top-left and bottom-right, stain bottom-left
  bubble: { top: 0.39, bottom: 0.19, left: 0.3, right: 0.2 }, // the hat top-left, the tail bottom-left
  banner: { top: 0.3, bottom: 0.3, left: 0.11, right: 0.11 }, // red pill frame, chalk centre
  button: { top: 0.3, bottom: 0.3, left: 0.16, right: 0.16 }
}
type Slices = (typeof SLICES)[keyof typeof SLICES]
// Texture sizes (px) of the nine-sliced art, for fitsCorners below.
const TEX: Record<string, { w: number; h: number }> = {
  'banner_l.png': { w: 838, h: 165 },
  'banner_s.png': { w: 419, h: 83 },
  'btn_normal.png': { w: 154, h: 58 },
  'btn_hover.png': { w: 154, h: 58 },
  'btn_pressed.png': { w: 154, h: 58 },
  'btn_selected.png': { w: 154, h: 58 }
}
// Smaller copies to fall back on when the corners don't fit (same art at half size)
const SMALLER: Record<string, string> = { 'banner_l.png': 'banner_s.png' }
/** The UI scale react-ecs applies to px values: min(real / virtual) per axis (the DUCK kit's virtual canvas). */
function uiScale() {
  const c = UiCanvasInformation.getOrNull(engine.RootEntity)
  if (!c || !c.width || !c.height) return 1
  const v = isMobile() ? { w: 1600, h: 720 } : { w: 1920, h: 1080 }
  return Math.min(c.width / v.w, c.height / v.h)
}
/** Nine-slice corners draw at (slice x texture px) and don't shrink with the UI scale, so on a small or low-res
 *  screen they can overrun a scaled-down box (2026-11-24 playtest: the vote panel's border on mobile / low res). */
function fitsCorners(file: string, slices: Slices, width: number, height: number) {
  const t = TEX[file]
  if (!t) return true
  const s = uiScale()
  return (slices.top + slices.bottom) * t.h <= height * s && (slices.left + slices.right) * t.w <= width * s
}
/** Nine-sliced, or with `size`: a smaller copy of the art, or stretched, whenever the corners wouldn't fit. */
const nine = (file: string, slices: Slices, tint?: Color4, size?: { width: number; height: number }) => {
  if (size && !fitsCorners(file, slices, size.width, size.height)) {
    const small = SMALLER[file]
    if (small && fitsCorners(small, slices, size.width, size.height)) file = small
    else return { texture: { src: ART + file }, textureMode: 'stretch' as const, color: tint }
  }
  return { texture: { src: ART + file }, textureMode: 'nine-slices' as const, textureSlices: slices, color: tint }
}
/** A picture drawn whole (lettering, the logo, the stopwatch). */
const picture = (file: string, width: number, height: number, extra?: Record<string, unknown>) => (
  <UiEntity uiTransform={{ width, height, flexShrink: 0, ...extra }} uiBackground={{ texture: { src: ART + file }, textureMode: 'stretch' }} />
)

// The icon sheet: 6 x 4 cells of 256 px (icons.png = the pack's atlases/colour.png), row by row from the top.
const ICONS = {
  burner: [0, 0], walkin: [1, 0], flood: [2, 0], oven: [3, 0], pepper: [4, 0], pantry: [5, 0],
  blender: [0, 1], radio: [1, 1], bell: [2, 1], tickets: [3, 1], check: [4, 1], box: [5, 1],
  right: [0, 2], left: [1, 2], stamp86: [2, 2], hat: [3, 2], hatSquashed: [4, 2], eye: [5, 2],
  ear: [0, 3], bucket: [1, 3], skip: [2, 3], close: [3, 3], music: [4, 3], putDown: [5, 3]
} as const
type ArtIcon = keyof typeof ICONS
/** UVs of cell (col, row-from-top) on a cols x rows sheet: bottom-left, top-left, top-right, bottom-right. */
function cellUvs(col: number, row: number, cols: number, rows: number) {
  const u0 = col / cols
  const u1 = (col + 1) / cols
  const v1 = 1 - row / rows
  const v0 = 1 - (row + 1) / rows
  return [u0, v0, u0, v1, u1, v1, u1, v0]
}
function icon(name: ArtIcon, size: number, margin?: { left?: number; right?: number; top?: number; bottom?: number }, alpha = 1) {
  const [c, r] = ICONS[name]
  return (
    <UiEntity
      uiTransform={{ width: size, height: size, flexShrink: 0, margin }}
      uiBackground={{ texture: { src: ART + 'icons.png' }, textureMode: 'stretch', uvs: cellUvs(c, r, 6, 4), color: Color4.create(1, 1, 1, alpha) }}
    />
  )
}
/** A trap's or lure's icon, by its chain id (../chains/*.ts, ../chains/lures.ts). */
const chainIcon = (id: string): ArtIcon | undefined => (id in ICONS ? (id as ArtIcon) : undefined)

// Text on the art: dark ink on paper (clipboard, bubble), cream on the chalk banners.
const INK = Color4.create(0.22, 0.14, 0.08, 1)
const INK_SOFT = Color4.create(0.22, 0.14, 0.08, 0.85) // 0.68 -> 0.85 (2026-11-24 playtest: to-do words not clear)
const INK_DONE = Color4.create(0.2, 0.48, 0.14, 1)
const INK_NOW = Color4.create(0.68, 0.12, 0.06, 1)
const CREAM = Color4.create(0.98, 0.93, 0.82, 1)

/** A plaque button (the pack's buttons/): hover and press states, gold "selected" for a choice that's on. */
const buttonState = new Map<string, { hover: number; down: boolean }>()
function plaqueButton(id: string, label: string, width: number, height: number, fontSize: number, onClick: () => void, selected = false) {
  const s = buttonState.get(id) ?? { hover: 0, down: false }
  buttonState.set(id, s)
  const file = selected ? 'btn_selected.png' : s.down ? 'btn_pressed.png' : s.hover > 0 ? 'btn_hover.png' : 'btn_normal.png'
  return (
    <UiEntity
      uiTransform={{ width, height, flexShrink: 0, justifyContent: 'center', alignItems: 'center' }}
      uiBackground={nine(file, SLICES.button, undefined, { width, height })}
      uiText={{ value: label, fontSize, color: selected ? INK : CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }}
      onMouseEnter={() => (s.hover = 1)}
      onMouseLeave={() => {
        s.hover = 0
        s.down = false
      }}
      onMouseDown={() => {
        s.down = true
        onClick()
      }}
      onMouseUp={() => (s.down = false)}
    />
  )
}

/** What the chef's line says on screen: a voiced line shows the wording he actually speaks (./chef/voice-lines.ts). */
const spoken = (says: string) => CHEF_VOICE[says]?.text ?? says

// ---- HUD: clock + hit pips ----
class HudLayer extends Layer {
  constructor() {
    // centred on the whole screen, like the toasts and the goal card ('interactable' leaves out the left HUD column,
    // which pushed its centre ~240 px right of theirs)
    super({ id: 'hud', zone: ZoneType.None, inset: 'none' })
  }
  protected body() {
    const st = chefState()
    if (!st || !inFight()) return null
    const needed = Math.max(1, st.needed)
    const hits = Math.min(st.hits, needed)
    const time = st.phase === 'lobby' ? FIGHT.timeLimit : st.timeLeft
    const live = st.phase === 'fight'
    const low = live && time <= LOW_TIME
    const panic = live && time <= PANIC_TIME
    const H = HUD
    let clock = (
      <UiEntity
        uiTransform={{ width: H.clock, height: 56, justifyContent: 'center', alignItems: 'center' }}
        uiText={{ value: mmss(time), fontSize: 44, color: low ? DANGER : CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }}
      />
    )
    if (panic) clock = <Shake id="clock-shake" width={H.clock} height={56} duration={0.35} count={3} offsetMax={6} burstInterval={0.65}>{clock}</Shake>
    else if (low) clock = <Pulse id="clock-pulse" width={H.clock} height={56} duration={0.5} scaleMin={1} scaleMax={1.12} burstInterval={0.5}>{clock}</Pulse>
    // the stopwatch's face fills red clockwise as the fight runs down (pie.png: 16 frames, 4 x 4)
    // after a win the dial stays where the clock stopped (it went blank before); in the lobby it's empty
    const gone = st.phase === 'lobby' ? 0 : st.phase === 'lost' ? 1 : 1 - Math.max(0, Math.min(1, time / FIGHT.timeLimit))
    const frame = Math.round(gone * 15)
    const W = H.watch
    const barWidth = H.padLeft + H.clock + 18 + needed * (H.pip + H.pipGap) + 22
    return (
      <UiEntity uiTransform={{ width: '100%', positionType: 'absolute', position: { top: 24 }, justifyContent: 'center' }}>
        <UiEntity
          uiTransform={{ width: barWidth, height: H.height, flexDirection: 'row', alignItems: 'center', padding: { left: H.padLeft } }}
          uiBackground={nine('banner_s.png', SLICES.banner)}
        >
          {/* the stopwatch hangs off the bar's left end */}
          <UiEntity uiTransform={{ positionType: 'absolute', position: { left: -W.width * 0.45, top: (H.height - W.height) / 2 - 4 }, width: W.width, height: W.height }}>
            {picture('stopwatch.png', W.width, W.height)}
            {frame > 0 ? (
              <UiEntity
                uiTransform={{ positionType: 'absolute', position: { left: W.width / 2 - W.face, top: W.height * 0.587 - W.face }, width: W.face * 2, height: W.face * 2 }}
                uiBackground={{ texture: { src: ART + 'pie.png' }, textureMode: 'stretch', uvs: cellUvs(frame % 4, Math.floor(frame / 4), 4, 4) }}
              />
            ) : null}
          </UiEntity>
          {clock}
          <UiEntity uiTransform={{ width: 2, height: 44, margin: { left: 4, right: 14 } }} uiBackground={{ color: Color4.create(1, 0.78, 0.2, 0.8) }} />
          <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center' }}>
            {Array.from({ length: needed }, (_, i) => {
              // a clean hat for each hit still to land, a squashed one for each landed
              const on = i < hits
              const pip = icon(on ? 'hatSquashed' : 'hat', H.pip, { right: H.pipGap }, on ? 1 : 0.55)
              // the newest pip bounces once (the id changes with the count, so it plays fresh)
              return on && i === hits - 1 ? (
                <Bounce key={`pip${i}`} id={`pip-${i}-${hits}`} looping={false} duration={0.5} burstCount={2} offsetMax={10}>
                  {pip}
                </Bounce>
              ) : (
                <UiEntity key={`pip${i}`}>{pip}</UiEntity>
              )
            })}
          </UiEntity>
        </UiEntity>
      </UiEntity>
    )
  }
}

// ---- Trap tracker ----
// Fits in 600 px under its top of 120 (review: 6 chains + 4 lures ran 850-990): only the chains on this
// fight, a chain he's wise to on one line, an active chain its name plus its hints (two most urgent each once three
// won't fit), DISTRACTIONS one line per lure. Layout maths in ../chains/index.ts (TRACKER, trackerLayout): the
// simulation measures the same numbers (tallest seen over 60 random 600 s fights: 4 chains 494, 5 chains 556, 6 chains 599 px).
const LINE_H = TRACKER.line
type TrapEntry = { id: string; name: string; lines: Line[]; wise?: string; colour?: [number, number, number] }
function trapLines(): { traps: TrapEntry[]; height: number } {
  const states = chainStates()
  const other = (id: string) => states.get(id)
  // only the chains in this fight's trap set (../chains/trap-set.ts)
  const on = CHAINS.filter((def) => !states.get(def.id)?.off).map((def) => {
    const s = states.get(def.id)
    const left = chainStepLeft(def.id)
    // 2026-11-25: the goal, then only the steps already done (the rest is for players to work out)
    const done = s && !s.wise ? def.hints(s, other, myAddress()).filter((l) => l.done).map((l) => ({ ...l, text: fillLeft(l.text, left) })) : []
    const lines: Line[] = s && !s.wise ? [{ text: def.goal, now: true }, ...done] : []
    return { def, s, wise: !!s?.wise, lines }
  })
  const fit = trackerLayout(on, LURES.filter((d) => (states.get(d.id)?.step ?? 'off') !== 'off').length)
  const traps = on.map(({ def, s, lines }) => {
    const name = def.title.toUpperCase()
    if (s && s.wise) {
      // collapsed to one line; a wise chain that still serves another says what it's still good for
      const still = servesNow(def, s, other) ? def.servesWhenWise?.tracker : undefined
      return { id: def.id, name, lines: [], wise: still ? `${name}: wise (${still})` : `${name}: he's wise to it` }
    }
    return { id: def.id, name, colour: def.colour, lines: fitHints(lines, fit.max) }
  })
  return { traps, height: fit.height }
}
let tallestLogged = TRACKER.maxHeight

function lureLines(): { id: string; line: Line }[] {
  const states = chainStates()
  const lines: { id: string; line: Line }[] = []
  for (const def of LURES) {
    const s = states.get(def.id)
    if (s && s.step !== 'off') lines.push({ id: def.id, line: lureLine(def, s, lureCoolLeft(def.id)) })
  }
  return lines
}

// Tracker, 2026-11-24 kitchen pass: dark ink on the clipboard (reads over any background), the trap's icon on its
// name, a tick / arrow / empty box per step. Padding keeps text inside the frame; the clip overhangs the top.
// Its padding and header are TRACKER.chrome in ../chains/index.ts.
const TRACK = { width: 440, top: 120, right: 16, text: 16, title: 17, head: 19, mark: 18, trapIcon: 24, pad: { top: 40, bottom: 34, left: 32, right: 28 } }
const CLIP = { width: 104, height: 67, overhang: 36 }
const STRIKE_DONE = true // false if a client shows the <s> tags as text
// The trap's glow colour (ChainDef.colour) as a small rounded chip by its name, so a glow in the kitchen reads as "that one"
const SWATCH = { width: 8, height: 20, right: 6 }
const swatch = (c: [number, number, number]) => (
  <UiEntity
    uiTransform={{ width: SWATCH.width, height: SWATCH.height, flexShrink: 0, margin: { right: SWATCH.right }, borderRadius: 3 }}
    uiBackground={{ color: Color4.create(c[0], c[1], c[2], 1) }}
  />
)

/** The step's marker: a tick when done, an arrow for the step to do now, an empty box for one still to come. */
const stepMark = (line: Line) => icon(line.done ? 'check' : line.now ? 'right' : 'box', TRACK.mark, { right: 8 }, line.done || line.now ? 1 : 0.7)

const trackerLine = (id: string, line: Line, lure?: ArtIcon) => (
  <UiEntity key={id} uiTransform={{ height: LINE_H, flexDirection: 'row', alignItems: 'center', margin: { left: lure ? 0 : 6 } }}>
    {lure ? icon(lure, TRACK.trapIcon - 2, { right: 6 }, line.now ? 1 : 0.75) : stepMark(line)}
    <UiEntity
      uiTransform={{ height: LINE_H, flexGrow: 1 }}
      // done steps are struck through (2026-11-24 playtest: "make it clearer they're done"); rich text <s> in the Explorer
      uiText={{ value: line.done && STRIKE_DONE ? `<s>${line.text}</s>` : line.text, fontSize: TRACK.text, color: line.done ? INK_DONE : line.now ? INK_NOW : INK_SOFT, textAlign: 'middle-left', textWrap: 'nowrap' }}
    />
  </UiEntity>
)

class TrackerLayer extends Layer {
  constructor() {
    super({ id: 'tracker', zone: ZoneType.None, inset: 'interactable' })
  }
  protected body() {
    const st = chefState()
    // not in the lobby either: the traps are locked and the chef is out, so "do this now" would be wrong
    if (!st || !inFight() || st.phase === 'won' || st.phase === 'lost' || st.phase === 'lobby') return null
    const distractions = lureLines()
    const { traps, height } = trapLines()
    if (height > tallestLogged) {
      tallestLogged = height
      console.log(`[ui] tracker ${height} px tall (${traps.length} chains, ${distractions.length} lures): over its ${TRACKER.maxHeight}`)
    }
    return (
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: TRACK.top, right: TRACK.right }, width: TRACK.width, flexDirection: 'column', padding: TRACK.pad }}
        uiBackground={nine('clipboard.png', SLICES.clipboard)}
      >
        {/* the clipboard's clip, over the top edge */}
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: -CLIP.overhang, left: (TRACK.width - CLIP.width) / 2 }, width: CLIP.width, height: CLIP.height }}
          uiBackground={{ texture: { src: ART + 'clip.png' }, textureMode: 'stretch' }}
        />
        <UiEntity uiTransform={{ height: 26, margin: { bottom: 4 } }} uiText={{ value: 'TRAPS', fontSize: TRACK.head, color: INK_NOW, textAlign: 'middle-left', textWrap: 'nowrap' }} />
        {traps.map((trap) => {
          const own = chainIcon(trap.id)
          return trap.wise ? (
            <UiEntity key={trap.name} uiTransform={{ height: LINE_H, margin: { top: TRACKER.gap }, flexDirection: 'row', alignItems: 'center' }}>
              {icon('stamp86', TRACK.trapIcon, { right: 6 })}
              <UiEntity
                uiTransform={{ height: LINE_H, flexGrow: 1 }}
                uiText={{ value: trap.wise, fontSize: TRACK.text, color: INK_SOFT, textAlign: 'middle-left', textWrap: 'nowrap' }}
              />
            </UiEntity>
          ) : (
            <UiEntity key={trap.name} uiTransform={{ flexDirection: 'column', margin: { top: TRACKER.gap } }}>
              <UiEntity uiTransform={{ height: TRACKER.title, flexDirection: 'row', alignItems: 'center' }}>
                {trap.colour ? swatch(trap.colour) : null}
                {own ? icon(own, TRACK.trapIcon, { right: 6 }) : null}
                <UiEntity uiTransform={{ height: TRACKER.title, flexGrow: 1 }} uiText={{ value: trap.name, fontSize: TRACK.title, color: INK, textAlign: 'middle-left', textWrap: 'nowrap' }} />
              </UiEntity>
              {trap.lines.map((line, i) => trackerLine(`${trap.name}${i}`, line))}
            </UiEntity>
          )
        })}
        {distractions.length > 0 && (
          <UiEntity uiTransform={{ flexDirection: 'column', margin: { top: 8 } }}>
            <UiEntity uiTransform={{ height: 24 }} uiText={{ value: 'DISTRACTIONS', fontSize: TRACK.title, color: INK_NOW, textAlign: 'middle-left', textWrap: 'nowrap' }} />
            {distractions.map(({ id, line }, i) => trackerLine(`lure${i}`, line, chainIcon(id) ?? 'bell'))}
          </UiEntity>
        )}
      </UiEntity>
    )
  }
}

// ---- Danger alert: when he's after me ----
let alertClock = 0
class AlertLayer extends Layer {
  constructor() {
    super({ id: 'alert', zone: ZoneType.None, inset: 'none' })
  }
  protected body() {
    const st = chefState()
    if (!st || !inFight()) return null
    // he gave up on me (out of reach) and is ignoring me for now: no alarm, just a tell that he's fuming
    if (st.target !== myAddress() && st.phase === 'fight' && st.snubbed && st.snubbed.split(',').includes(myAddress())) {
      return (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 110 }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
          <UiEntity
            uiTransform={{ width: 680, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: BORDER }}
            uiBackground={{ color: PANEL }}
            uiText={{ value: "He can't reach you there, and he's FUMING. Ignored... for now.", fontSize: 18, color: GOLD, textAlign: 'middle-center', textWrap: 'nowrap' }}
          />
        </UiEntity>
      )
    }
    if (st.target !== myAddress()) return null
    // 2026-11-24 (chef/brain.ts): his paw in my hole; waiting outside it; looking for me
    const reaching = st.mode === 'reachin' || st.mode === 'yank'
    const chasing = st.mode === 'chase' || reaching
    const noticed = st.mode === 'notice'
    const lurking = st.mode === 'stakeout' || st.mode === 'search'
    if (lurking) {
      return (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 110 }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
          <UiEntity
            uiTransform={{ width: 520, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: BORDER }}
            uiBackground={{ color: PANEL }}
            uiText={{
              value: st.mode === 'stakeout' ? "He's waiting by the hole... take a pipe, or wait him out." : "He's looking for you. Stay hidden!",
              fontSize: 18, color: GOLD, textAlign: 'middle-center'
            }}
          />
        </UiEntity>
      )
    }
    if (!chasing && !noticed) return null
    const beat = 0.5 + 0.5 * Math.sin(alertClock * (chasing ? 12 : 6))
    const edge = chasing ? Color4.create(1, 0.15, 0.1, 0.35 + 0.45 * beat) : Color4.create(1, 0.85, 0.2, 0.25 + 0.3 * beat)
    const sure = Math.max(0, Math.min(100, st.alert ?? 0)) // the suspicion meter while he peers at me
    return (
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, borderWidth: 14, borderColor: edge, pointerFilter: 'none', justifyContent: 'center' }}
      >
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 110 }, width: '100%', justifyContent: 'center' }}>
          <Pulse id={chasing ? 'alert-chase' : 'alert-notice'} width={520} height={60} duration={chasing ? 0.35 : 0.6} scaleMax={1.08} burstInterval={0.1}>
            <UiEntity
              uiTransform={{ width: 520, height: 60, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}
              uiBackground={{ color: chasing ? Color4.create(0.5, 0.05, 0.03, 0.85) : Color4.create(0.4, 0.3, 0.02, 0.8) }}
              uiText={{
                value: reaching ? 'HIS PAW IS COMING IN! GET TO THE BACK!' : chasing ? 'HE SEES YOU! HIDE!' : 'He spotted something... get out of sight!',
                fontSize: reaching ? 26 : chasing ? 34 : 24, color: WHITE, textAlign: 'middle-center', textWrap: 'nowrap'
              }}
            />
          </Pulse>
          {noticed ? (
            <UiEntity
              uiTransform={{ positionType: 'absolute', position: { top: 66 }, width: 360, height: 12, borderRadius: 6, borderWidth: 2, borderColor: BORDER }}
              uiBackground={{ color: Color4.create(0, 0, 0, 0.6) }}
            >
              <UiEntity uiTransform={{ width: `${sure}%`, height: '100%', borderRadius: 4 }} uiBackground={{ color: Color4.create(1, 0.85 - 0.6 * (sure / 100), 0.1, 1) }} />
            </UiEntity>
          ) : null}
        </UiEntity>
      </UiEntity>
    )
  }
}

// ---- End screens ----
let wonWithLeft = 0
// lettering sizes keep the art's aspect (victory 532 x 223); `overlap` tucks the lettering onto the banner's top
// countdown: the extra banner height for the "Back to the lobby in n" line (30 px line + a little air)
const END = { banner: { width: 900, height: 190 }, lettering: { width: 430, height: 180 }, overlap: 44, countdown: 40 }
// ---- The lobby between fights (chef/brain.ts LOBBY): no chef, traps locked, a vote to start ----
// top 116: the clock bar ends at 100 px
const LOBBY_PANEL = { top: 116, width: 760, height: 200, title: 34, sub: 18, button: { width: 300, height: 52, fontSize: 22 } }
function lobbyPanel(st: { startsIn: number; waitingOn: number; present: number; voted: string }) {
  const votes = st.voted ? st.voted.split(',').length : 0
  const mine = hasVoted()
  const title =
    st.startsIn > 0 ? `FIGHT STARTS IN ${st.startsIn}` : votes > 0 && votes * 2 >= st.present ? 'WAITING FOR PLAYERS' : 'THE CHEF IS OUT'
  const watching = st.waitingOn > 0 ? `  -  ${st.waitingOn} still watching the intro` : ''
  const sub =
    st.startsIn > 0
      ? votes < st.present
        ? `Votes ${votes} / ${st.present}${watching}  -  everyone voting starts it sooner`
        : `Everyone's in. Get ready!${watching}`
      : `Explore the kitchen. Votes ${votes} / ${st.present}${watching}`
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: LOBBY_PANEL.top }, width: '100%', justifyContent: 'center' }}>
      <UiEntity
        uiTransform={{ width: LOBBY_PANEL.width, height: LOBBY_PANEL.height, flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}
        uiBackground={nine('banner_l.png', SLICES.banner, undefined, LOBBY_PANEL)}
      >
        <UiEntity uiTransform={{ height: 44 }} uiText={{ value: title, fontSize: LOBBY_PANEL.title, color: GOLD, textAlign: 'middle-center', textWrap: 'nowrap' }} />
        <UiEntity uiTransform={{ height: 28, margin: { bottom: 6 } }} uiText={{ value: sub, fontSize: LOBBY_PANEL.sub, color: CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }} />
        {/* "VOTED - TAKE IT BACK" ran far past the 300 px button */}
        {plaqueButton('lobby-vote', mine ? 'VOTED (UNDO)' : 'VOTE TO START', LOBBY_PANEL.button.width, LOBBY_PANEL.button.height, LOBBY_PANEL.button.fontSize, () => voteToStart(!mine), mine)}
      </UiEntity>
    </UiEntity>
  )
}

class EndLayer extends Layer {
  constructor() {
    super({ id: 'end', zone: ZoneType.None, inset: 'none' }) // same centre line as the clock and the toasts
  }
  protected body() {
    const st = chefState()
    if (!st || !inFight()) return null
    if (st.phase === 'lobby') return lobbyPanel(st)
    if (victory.letterbox) return null // the victory cinematic first (./chef/ending.ts): the banner covered his head
    const won = st.phase === 'won' && st.mode === 'gone'
    if (!won && st.phase !== 'lost') return null
    // a win: the VICTORY! lettering over a chalk banner; a loss: the banner alone, its title in red
    const E = END
    const title = won ? 'THE KITCHEN IS YOURS!' : 'THE CHEF WINS!'
    const sub = won ? `The chef gave up with ${mmss(wonWithLeft)} to spare.` : "Time's up. He's kept his kitchen... for now."
    // Fixed positions, no Pulse: Pulse resizes only its own box (at rest it sat at 80%), which slid the banner up
    // under the lettering. The banner's text starts below the strip the lettering covers.
    const lettering = won ? E.lettering.height - E.overlap : 0
    const banner = E.banner.height + (st.startsIn > 0 ? E.countdown : 0) // taller while "Back to the lobby in n" shows
    const height = lettering + banner
    return (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 130 }, width: '100%', justifyContent: 'center' }}>
        <UiEntity uiTransform={{ width: E.banner.width, height }}>
          <UiEntity
            uiTransform={{
              width: E.banner.width, height: banner, positionType: 'absolute', position: { top: lettering, left: 0 },
              flexDirection: 'column', justifyContent: 'center', alignItems: 'center', padding: { top: won ? E.overlap : 0 }
            }}
            uiBackground={nine('banner_l.png', SLICES.banner)}
          >
            <UiEntity uiTransform={{ height: 60 }} uiText={{ value: title, fontSize: 46, color: won ? GOLD : DANGER, textAlign: 'middle-center', textWrap: 'nowrap' }} />
            <UiEntity uiTransform={{ height: 32 }} uiText={{ value: sub, fontSize: 22, color: CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }} />
            {st.startsIn > 0 ? (
              <UiEntity uiTransform={{ height: 30 }} uiText={{ value: `Back to the lobby in ${st.startsIn}`, fontSize: 20, color: GOLD, textAlign: 'middle-center', textWrap: 'nowrap' }} />
            ) : null}
          </UiEntity>
          {won ? (
            <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: (E.banner.width - E.lettering.width) / 2 }, width: E.lettering.width, height: E.lettering.height }}>
              {picture('victory.png', E.lettering.width, E.lettering.height)}
            </UiEntity>
          ) : null}
        </UiEntity>
      </UiEntity>
    )
  }
}

// ---- The intro's cinema chrome ----
/** Black fade over everything while a mouse-hole move hides its teleport (./burrows.ts). */
class FadeLayer extends Layer {
  constructor() {
    super({ id: 'tunnel-fade', zone: ZoneType.None, inset: 'none', zIndex: 30 })
  }
  protected body() {
    if (tunnelFade.alpha <= 0.001) return null
    return (
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, pointerFilter: 'none' }}
        uiBackground={{ color: Color4.create(0, 0, 0, Math.min(1, tunnelFade.alpha)) }}
      />
    )
  }
}

class CinemaLayer extends Layer {
  constructor() {
    super({ id: 'cinema', zone: ZoneType.None, inset: 'none', zIndex: 10 })
  }
  protected body() {
    if (!cine.playing && !intro.active && !victory.letterbox) return null
    // the victory cinematic (./chef/ending.ts) borrows the bars: the chef's line in the bottom one
    const speaker = victory.letterbox ? 'CHEF' : cine.speaker
    const caption = victory.letterbox ? victory.caption : cine.caption
    const bar = { width: '100%' as const, height: '13%' as const, positionType: 'absolute' as const }
    return (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, pointerFilter: 'none' }}>
        {!cine.card && <UiEntity uiTransform={{ ...bar, position: { top: 0, left: 0 } }} uiBackground={{ color: BLACK }} />}
        {!cine.card && (
          <UiEntity
            uiTransform={{ ...bar, position: { bottom: 0, left: 0 }, justifyContent: 'center', alignItems: 'center', flexDirection: 'row' }}
            uiBackground={{ color: BLACK }}
          >
            {speaker && (
              <UiEntity uiTransform={{ height: 40, margin: { right: 14 } }} uiText={{ value: `${speaker}:`, fontSize: 30, color: GOLD, textAlign: 'middle-right', textWrap: 'nowrap' }} />
            )}
            <UiEntity uiTransform={{ maxWidth: '75%' }} uiText={{ value: caption, fontSize: 30, color: WHITE, textAlign: 'middle-left', textWrap: 'wrap' }} />
          </UiEntity>
        )}
        {cine.canSkip && (
          // in the top letterbox bar: bottom-right is where the phone's jump and action buttons take the taps, and
          // right 280 keeps it clear of the preview's LOCAL TOOLS box in the top-right corner
          <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 34, right: 280 }, flexDirection: 'row', alignItems: 'center' }}>
            <UiEntity uiTransform={{ width: 80, height: 40, margin: { right: 6 } }} uiText={{ value: 'SKIP', fontSize: 24, color: CREAM, textAlign: 'middle-right', textWrap: 'nowrap' }} />
            <UiEntity uiTransform={{ width: 72, height: 72 }} onMouseDown={skipCinematic}>
              {icon('skip', 72)}
            </UiEntity>
          </UiEntity>
        )}
        {cine.card && <GoalCard />}
      </UiEntity>
    )
  }
}

// The goal card: the KITCHEN PESTS logo (566 x 406 art) over a chalk banner with the goal and three how-tos.
// It stays up until the player closes it (GOT IT, or E: ../cinematic.ts closeGoalCard), over a light dimmer so it reads.
// Fixed positions, no Pulse (Pulse resizes only its own box, which slid the banner under the logo).
const GOAL = { width: 1040, banner: 200, logo: { width: 420, height: 301 }, overlap: 46, gap: 16, button: { width: 320, height: 60, fontSize: 24 } }
const GoalCard = () => {
  const G = GOAL
  const bannerTop = G.logo.height - G.overlap
  const buttonTop = bannerTop + G.banner + G.gap
  const height = buttonTop + G.button.height
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
      uiBackground={{ color: Color4.create(0, 0, 0, 0.35) }}
    >
      <UiEntity uiTransform={{ width: G.width, height }}>
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: buttonTop, left: (G.width - G.button.width) / 2 }, width: G.button.width, height: G.button.height }}
        >
          {plaqueButton('goal-card-close', 'GOT IT!   (E)', G.button.width, G.button.height, G.button.fontSize, closeGoalCard)}
        </UiEntity>
        <UiEntity
          uiTransform={{ width: G.width, height: G.banner, positionType: 'absolute', position: { top: bannerTop, left: 0 }, flexDirection: 'column', justifyContent: 'center', alignItems: 'center', padding: { top: 10 } }}
          uiBackground={nine('banner_l.png', SLICES.banner)}
        >
            <UiEntity
              uiTransform={{ height: 50 }}
              uiText={{ value: `Cause ${cine.needed} disasters in ${mmss(FIGHT.timeLimit)} and he quits.`, fontSize: 34, color: GOLD, textAlign: 'middle-center', textWrap: 'nowrap' }}
            />
            <UiEntity
              uiTransform={{ height: 38 }}
              uiText={{ value: 'Each trap takes a few steps, and the set changes every fight.', fontSize: 25, color: CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }}
            />
            <UiEntity
              uiTransform={{ height: 38 }}
              uiText={{ value: 'Follow the glow. Lures pull him away. Stay out of sight.', fontSize: 25, color: CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }}
            />
        </UiEntity>
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: (G.width - G.logo.width) / 2 }, width: G.logo.width, height: G.logo.height }}>
          {picture('logo.png', G.logo.width, G.logo.height)}
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

// ---- Toasts: hits, throws, warnings ----
/** A chalk banner (the timer bar art) with a title and an optional line under it, and an optional icon on the left. */
function chalkBanner(width: number, height: number, title: string, sub: string, color: Color4, lead?: ArtIcon, titleSize = 30, subSize = 18) {
  return (
    <UiEntity
      uiTransform={{ width, height, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: { left: 30, right: 30 } }}
      uiBackground={nine('banner_s.png', SLICES.banner)}
    >
      {lead ? icon(lead, Math.min(56, height - 20), { right: 12 }) : null}
      <UiEntity uiTransform={{ flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
        <UiEntity uiTransform={{ height: titleSize + 8 }} uiText={{ value: title, fontSize: titleSize, color, textAlign: 'middle-center', textWrap: 'nowrap' }} />
        {sub ? <UiEntity uiTransform={{ height: subSize + 10 }} uiText={{ value: sub, fontSize: subSize, color: CREAM, textAlign: 'middle-center', textWrap: 'nowrap' }} /> : null}
      </UiEntity>
    </UiEntity>
  )
}

function toast(title: string, sub: string, color: Color4, lead?: ArtIcon) {
  showToast({
    position: 'bottom',
    duration: 3,
    width: 640,
    height: 90,
    scalePulse: true,
    group: 'kitchen',
    groupPolicy: 'queue',
    content: () => chalkBanner(640, 90, title, sub, color, lead)
  })
}

/** A big moment: the pack's lettering (GO!, HIT!, GOTCHA!) over a chalk banner with the details. */
const LETTERING = { go: { width: 300, height: 134 }, hit: { width: 300, height: 162 }, gotcha: { width: 300, height: 161 } }
function letteringToast(art: keyof typeof LETTERING, title: string, sub: string, seconds: number, width = 640) {
  const L = LETTERING[art]
  const banner = sub && title ? 96 : 66
  const overlap = 26
  const height = L.height - overlap + banner
  showToast({
    position: 'bottom',
    duration: seconds,
    width,
    height,
    scalePulse: true,
    group: 'kitchen',
    groupPolicy: 'queue',
    content: () => (
      <UiEntity uiTransform={{ width, height, flexDirection: 'column', alignItems: 'center' }}>
        <UiEntity uiTransform={{ width, height: banner, positionType: 'absolute', position: { bottom: 0 } }}>
          {chalkBanner(width, banner, title || sub, title ? sub : '', title ? GOLD : CREAM, undefined, title ? 26 : 20, 20)}
        </UiEntity>
        {picture(`${art}.png`, L.width, L.height)}
      </UiEntity>
    )
  })
}

/** The radio changed station (../chains/lures.ts): what's on now. Its own corner, so it never holds up the others. */
function nowPlaying(station: number) {
  const name = RADIO_STATIONS[station]?.name ?? ''
  showToast({
    position: 'bottomLeft',
    duration: 3,
    width: 360,
    height: 70,
    group: 'radio',
    groupPolicy: 'replace',
    content: () => chalkBanner(360, 70, 'NOW PLAYING', name, GOLD, 'music', 14, 22)
  })
}

/** A trap step landed, anyone's (./trap-progress.ts): the trap's name in its colour and the step, in the same queue as
 *  the other kitchen toasts so it never overlaps them. Co-op players see each other's progress this way. */
const STEP_TOAST = { width: 520, height: 70, seconds: 2.5 }
function stepToast(def: ChainDef, step: string) {
  const c = def.colour
  showToast({
    position: 'bottom',
    duration: STEP_TOAST.seconds,
    width: STEP_TOAST.width,
    height: STEP_TOAST.height,
    group: 'kitchen',
    groupPolicy: 'queue',
    content: () => chalkBanner(STEP_TOAST.width, STEP_TOAST.height, def.title.toUpperCase(), step, Color4.create(c[0], c[1], c[2], 1), chainIcon(def.id), 20, 18)
  })
}

/** A hit: the HIT! lettering, the count and the chain's reaction line. Same queue, so it never overlaps the others. */
const hitToast = (count: string, reaction: string) => letteringToast('hit', count, reaction, HIT_TOAST.seconds, HIT_TOAST.width)

/** A refused press (../traps.ts): one short line at the top, rate-limited, never the same line twice in a row soon. */
let refusedAt = -100
let refusedLine = ''
function refuseToast(why: string) {
  const R = REFUSE_TOAST
  if (uiClock - refusedAt < R.every) return
  if (why === refusedLine && uiClock - refusedAt < R.repeatAfter) return
  refusedAt = uiClock
  refusedLine = why
  showToast({
    position: 'top',
    duration: R.seconds,
    width: R.width,
    height: R.height,
    group: 'refused',
    groupPolicy: 'replace',
    content: () => chalkBanner(R.width, R.height, why, '', WARN, undefined, R.fontSize)
  })
}

// ---- Hit flash: a brief gold edge round the screen ----
let uiClock = 0
let flashLeft = 0
class FlashLayer extends Layer {
  constructor() {
    super({ id: 'flash', zone: ZoneType.None, inset: 'none' })
  }
  protected body() {
    if (flashLeft <= 0 || !inFight()) return null
    const k = flashLeft / HIT_FLASH.seconds
    return (
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, borderWidth: HIT_FLASH.edge, borderColor: Color4.create(1, 0.78, 0.2, HIT_FLASH.alpha * k * k), pointerFilter: 'none' }}
      />
    )
  }
}

// ---- The chef's line as a caption (the TextShape over his head is hard to read from the floor) ----
let captionText = ''
let captionLeft = 0
// The put-down hint (2026-11-24 playtest: "need a tooltip for dropping things when you pick them up"): a small chalk
// banner above the caption line for as long as you carry something.
const CARRY_HINT = { width: 520, height: 70, bottom: '22%' as const }
const CARRY_NAMES: Record<string, string> = { 'Sink Plug': 'the sink plug' }
class CarryHintLayer extends Layer {
  constructor() {
    super({ id: 'carry-hint', zone: ZoneType.None, inset: 'none' })
  }
  protected body() {
    const name = carriedByMe()
    if (!name || !inFight()) return null
    const what = CARRY_NAMES[name] ?? name.toLowerCase()
    const how = isMobile() ? 'Tap the put-down button to put it back' : 'Press F to put it back'
    return (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: CARRY_HINT.bottom }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
        {chalkBanner(CARRY_HINT.width, CARRY_HINT.height, `Carrying ${what}`, how, GOLD, 'putDown', 22, 16)}
      </UiEntity>
    )
  }
}

class CaptionLayer extends Layer {
  constructor() {
    super({ id: 'caption', zone: ZoneType.None, inset: 'none' }) // same centre line as the toasts above it
  }
  protected body() {
    const st = chefState()
    // (not under the victory cinematic: its letterbox shows the line, ./chef/ending.ts)
    if (!st || !inFight() || victory.letterbox || !captionText || captionLeft <= 0 || st.says !== captionText) return null
    const a = Math.min(1, captionLeft / CAPTION.fade)
    const C = CAPTION
    const text = spoken(captionText) // the wording he actually speaks, not the line's key
    const height = text.length > C.oneLine ? C.twoLines : C.height
    return (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: C.bottom }, width: '100%', justifyContent: 'center', pointerFilter: 'none' }}>
        <UiEntity
          uiTransform={{ width: C.width, height, flexDirection: 'row', alignItems: 'center', padding: C.pad }}
          uiBackground={nine('bubble.png', SLICES.bubble, Color4.create(1, 1, 1, a))}
        >
          <UiEntity
            uiTransform={{ height: height - C.pad.top - C.pad.bottom, flexGrow: 1 }}
            uiText={{ value: text, fontSize: C.fontSize, color: Color4.create(INK.r, INK.g, INK.b, a), textAlign: 'middle-center', textWrap: 'wrap' }}
          />
        </UiEntity>
      </UiEntity>
    )
  }
}

// ---- Roof easter egg (../roof.ts): the survivor's diary page, and the vent-slat frame while peeking ----
const PAPER = Color4.create(0.97, 0.93, 0.8, 0.97)
const DIARY_UI = { width: 640, height: 430, pad: 34, title: 30, body: 22, foot: 16 }
const SLATS = { count: 4, height: 26, gap: 18, alpha: 0.82 } // per edge, top and bottom

/** A diary button: the pack's close / arrow icon, clickable. */
function roofButton(glyph: ArtIcon, onClick: () => void) {
  return (
    <UiEntity uiTransform={{ width: 48, height: 44, flexShrink: 0, justifyContent: 'center', alignItems: 'center', margin: { left: 4, right: 4 } }} onMouseDown={onClick}>
      {icon(glyph, 44)}
    </UiEntity>
  )
}

class RoofLayer extends Layer {
  constructor() {
    super({ id: 'roof', zone: ZoneType.None, inset: 'none' }) // full screen, so the vent slats reach both edges
  }
  protected body() {
    if (roof.peeking) {
      const bars = []
      for (let i = 0; i < SLATS.count; i++) {
        const y = i * (SLATS.height + SLATS.gap)
        const a = SLATS.alpha * (1 - i / (SLATS.count + 1))
        bars.push(<UiEntity key={`t${i}`} uiTransform={{ positionType: 'absolute', position: { top: y, left: 0 }, width: '100%', height: SLATS.height, pointerFilter: 'none' }} uiBackground={{ color: Color4.create(0.06, 0.06, 0.07, a) }} />)
        bars.push(<UiEntity key={`b${i}`} uiTransform={{ positionType: 'absolute', position: { bottom: y, left: 0 }, width: '100%', height: SLATS.height, pointerFilter: 'none' }} uiBackground={{ color: Color4.create(0.06, 0.06, 0.07, a) }} />)
      }
      return (
        <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', pointerFilter: 'none' }}>
          {bars}
          <UiEntity
            uiTransform={{ positionType: 'absolute', position: { bottom: SLATS.count * (SLATS.height + SLATS.gap) + 10 }, width: '100%', height: 40, justifyContent: 'center', pointerFilter: 'none' }}
          >
            <UiEntity
              uiTransform={{ width: 560, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' }}
              uiBackground={{ color: PANEL }}
              uiText={{ value: 'PEEKING DOWN THE VENT  -  E to climb back out', fontSize: 18, color: GOLD, textAlign: 'middle-center', textWrap: 'nowrap' }}
            />
          </UiEntity>
        </UiEntity>
      )
    }
    if (!roof.diaryOpen) return null
    const page = DIARY[roof.page]
    if (!page) return null
    const D = DIARY_UI
    return (
      <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}>
        <UiEntity
          uiTransform={{ width: D.width, height: D.height, flexDirection: 'column', padding: D.pad, borderRadius: 6, borderWidth: 3, borderColor: Color4.create(0.55, 0.38, 0.2, 1) }}
          uiBackground={{ color: PAPER }}
        >
          <UiEntity uiTransform={{ width: '100%', height: D.title + 12, flexDirection: 'row', justifyContent: 'space-between' }}>
            <UiEntity uiTransform={{ height: D.title + 12 }} uiText={{ value: page.day.toUpperCase(), fontSize: D.title, color: INK, textAlign: 'middle-left', font: 'serif', textWrap: 'nowrap' }} />
            {roofButton('close', diaryClose)}
          </UiEntity>
          <UiEntity uiTransform={{ width: '100%', height: 2, margin: { top: 4, bottom: 14 } }} uiBackground={{ color: INK_SOFT }} />
          <UiEntity
            uiTransform={{ width: '100%', flexGrow: 1 }}
            uiText={{ value: page.text, fontSize: D.body, color: INK, textAlign: 'top-left', font: 'serif', textWrap: 'wrap' }}
          />
          <UiEntity uiTransform={{ width: '100%', height: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            {roofButton('left', () => diaryTurn(-1))}
            <UiEntity
              uiTransform={{ height: 40, flexGrow: 1 }}
              uiText={{ value: `page ${roof.page + 1} of ${DIARY.length}  -  E next  -  F back`, fontSize: D.foot, color: INK_SOFT, textAlign: 'middle-center', textWrap: 'nowrap' }}
            />
            {roofButton('right', () => diaryTurn(1))}
          </UiEntity>
        </UiEntity>
      </UiEntity>
    )
  }
}

function setupToasts() {
  let last: { hits: number; grabId: number; phase: string; timeLeft: number; needed: number; says: string } | null = null
  let radioWas = -1 // the radio's station flags as last seen (-1: not seen yet, so nothing on arrival)
  engine.addSystem((dt) => {
    alertClock += dt
    uiClock += dt
    flashLeft = Math.max(0, flashLeft - dt)
    captionLeft = Math.max(0, captionLeft - dt)
    for (const [, s] of engine.getEntitiesWith(ChainState)) {
      if (s.id !== 'radio') continue
      if (radioWas >= 0 && s.flags !== radioWas && s.flags > 0 && inFight()) nowPlaying(shownStation(s.flags))
      radioWas = s.flags
    }
    const st = chefState()
    if (!st) return
    const prev = last
    last = { hits: st.hits, grabId: st.grabId, phase: st.phase, timeLeft: st.timeLeft, needed: st.needed, says: st.says }
    if (!prev || !inFight()) return // nothing on arrival or during the intro
    if (st.phase === 'won' && prev.phase !== 'won') wonWithLeft = st.timeLeft
    if (st.phase === 'fight' && prev.phase === 'lobby') letteringToast('go', '', `${st.needed} hits before the clock runs out`, 3)
    if (st.hits > prev.hits) flashLeft = HIT_FLASH.seconds // the winning hit flashes too (its toast is the end screen)
    if (st.hits > prev.hits && st.hits < st.needed) hitToast(`${st.hits} / ${st.needed}`, chainFor(st.hitBy)?.reaction ?? '')
    if (st.says !== prev.says) {
      captionText = st.says
      captionLeft = st.says ? CAPTION.seconds + CAPTION.fade : 0
    }
    if (st.grabId !== prev.grabId) {
      if (st.target === myAddress()) letteringToast('gotcha', '', 'Out the window! Find a mouse hole back in.', 3)
      else toast('A HUMAN GOT CAUGHT!', 'Out the window they go...', WARN, 'bucket')
    }
    if (st.phase === 'fight') {
      for (const mark of [60, 30]) {
        if (prev.timeLeft > mark && st.timeLeft <= mark) toast(mark === 60 ? '1 MINUTE LEFT!' : '30 SECONDS!', '', DANGER)
      }
    }
  })
}

export function setupUi() {
  SetupUiComponentKit({
    layers: [new HudLayer(), new TrackerLayer(), new FlashLayer(), new AlertLayer(), new CaptionLayer(), new CarryHintLayer(), new EndLayer(), new CinemaLayer(), new RoofLayer(), toastHostLayer, new FadeLayer()]
  })
  roofHooks.toast = (title, sub) => toast(title, sub, GOLD)
  setupToasts()
  onPressRefused(refuseToast)
  onSongPicked(nowPlaying)
  onStepLanded(stepToast)
}

// Kit pieces kept for later polish passes (a custom kitchen theme, panels with textures).
void Background
void Row
void Column
void Text
