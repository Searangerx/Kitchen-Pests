// The radio's song button (2026-11-24 playtest: "a button on the radio to toggle what song is playing, just for the
// players"). Client-only and cosmetic: pressing the radio's body (the "Kitchen Radio" piece; the dial is still the
// static lure, ./chains/lures.ts) steps THIS player's music to the next station. The server's station (picked per
// fight) is unchanged and nobody else hears the difference. While the radio is on static the button does nothing,
// so the distraction still mutes the music. ./sfx.ts plays shownStation(); ./ui.tsx shows "NOW PLAYING".
import { engine, InputAction, pointerEventsSystem } from '@dcl/sdk/ecs'
import { ChainState } from './chef/shared'
import { RADIO_STATIONS, stationOf, onStatic } from './chains/lures'
import { cine } from './cinematic'

const RADIO_PIECE = 'Kitchen Radio'
const REACH = 16 // metres (the dial's lure reach is the same order: you press it from the counter top)

let offset = 0 // stations stepped on from the server's
let picked: (station: number) => void = () => {}

/** The station this player hears for the radio's synced flags (0-based index into RADIO_STATIONS). */
export const shownStation = (flags: number) => (stationOf(flags) + offset) % RADIO_STATIONS.length

/** ./ui.tsx: shows "NOW PLAYING" when this player picks a song. */
export function onSongPicked(show: (station: number) => void) {
  picked = show
}

function radioState() {
  for (const [, s] of engine.getEntitiesWith(ChainState)) if (s.id === 'radio') return s
  return null
}

export function setupRadioChoice() {
  const radio = engine.getEntityOrNullByName(RADIO_PIECE)
  if (radio === null) {
    console.log(`[radio] no "${RADIO_PIECE}" piece: no song button`)
    return
  }
  pointerEventsSystem.onPointerDown(
    { entity: radio, opts: { button: InputAction.IA_PRIMARY, hoverText: 'Change the song (just for you)', maxDistance: REACH } },
    () => {
      const s = radioState()
      if (cine.playing || (s && onStatic(s.step))) return // the intro cue keeps its song; static stays static
      offset = (offset + 1) % RADIO_STATIONS.length
      picked(shownStation(s?.flags ?? 0))
    }
  )
}
