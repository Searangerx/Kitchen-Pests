// The chef's chain errands: every trip the chains ask of him, built once from the chain data and hooks,
// plus the lookups the brain makes (a station's errand, a mess fix, a chore, a summon, a lure trip). Plain code, no
// engine imports: ./brain.ts (run by ./server.ts and by the plain-node simulations) builds on this.
// ChainDef.stops / chores / summon name an errand here by key (ERRAND KEYS below); adding a chain = add its errand here.
import { createRunner, milkRun, flourRun, toolChore, carryRun, fixErrand, lureErrand, ovenRun, pepperRun, tidyRun } from './errands'
import type { Begin, Errand, Spot } from './errands'
import { CHEF_LOOP } from './loop'
import { CHAINS } from '../chains'
import type { ChainRules } from '../chains/rules'
import type { Chore, Mess } from '../chains/types'
import { RANGE_STOP, MILK_STOP, BURN_SPOT, BURNER, MILK_JUG, burnerHooks, burner as burnerDef } from '../chains/burner'
import { PANTRY, PREP_STOP, STORAGE_STOP, SACK_FACE, pantryHooks } from '../chains/pantry'
import { FLOOD_TIMING, PLATES, MOP, MOP_STOP, MOP_WORK, DISH_PIT, PLATE_STOP, PLATES_CARRY, floodHooks } from '../chains/flood'
import { WALKIN, DOOR_STOP, THERMO_STOP, WEDGE_STOP, walkinHooks } from '../chains/walkin'
import { OVEN, MITTS_STOP, OVEN_STOP, MITTS_CARRY, MITTS_HIDDEN, DISH_PIT_STOP, ovenHooks } from '../chains/oven'
import { PEPPER, MILL_FACE, PAN_FACE, PAN_LOOSE, LID_LOOSE, pepperHooks } from '../chains/pepper'
import { LURE } from '../chains/lures'
import type { LureRules, Pending } from '../chains/lure-rules'

export { createRunner }

/** Carry on along the loop just after a station (by label). */
export const loopAfter = (label: string | undefined) => {
  const i = label ? CHEF_LOOP.findIndex((w) => w.label === label) : -1
  return i < 0 ? undefined : { wp: (i + 1) % CHEF_LOOP.length, pause: 1.5 }
}
/** Carry on along the loop at a station (skip: the one after it), no pause. */
export const loopAt = (then: { label: string; skip?: boolean }) => {
  const i = CHEF_LOOP.findIndex((w) => w.label === then.label)
  return i < 0 ? undefined : { wp: then.skip ? (i + 1) % CHEF_LOOP.length : i, pause: 0 }
}

export function createChainErrands(k: { chains: ChainRules; lures: LureRules; walkSpeed: number; chefAt: () => Spot }) {
  const { chains, lures } = k
  const handle = (id: string) => ({
    get: () => chains.get(id),
    set: (p: Parameters<ChainRules['set']>[1], why: string) => chains.set(id, p, why),
    rearm: (why: string) => chains.rearm(id, why),
    hold: (seconds: number) => chains.hold(id, seconds),
    fixed: (mess: string, seconds: number) => chains.fixed(id, mess, seconds)
  })
  const burner = burnerHooks(handle('burner'))
  const pantry = pantryHooks(handle('pantry'))
  const flood = floodHooks(handle('flood'))
  const walkin = walkinHooks(handle('walkin'))
  const oven = ovenHooks(handle('oven'))
  const pepper = pepperHooks(handle('pepper'))

  // ---- ERRAND KEYS (named by ChainDef.stops / chores / summon) ----
  const errands: Record<string, Errand> = {
    // Hot Burner: taste, fetch milk (from inside the walk-in when the Walk-in Lock-in is on), hand on the burner
    'milk-run': milkRun({
      range: RANGE_STOP,
      milk: MILK_STOP,
      burnSpot: BURN_SPOT,
      jug: MILK_JUG,
      tasteSeconds: BURNER.tasteSeconds,
      milkSeconds: BURNER.milkSeconds,
      burnSeconds: BURNER.burnSeconds,
      speed: k.walkSpeed * 1.3,
      afterFix: loopAfter('range')!,
      burner,
      walkIn: {
        door: DOOR_STOP,
        thermo: THERMO_STOP,
        wedge: WEDGE_STOP,
        seconds: {
          grab: WALKIN.grabSeconds,
          bang: WALKIN.bangSeconds,
          shiver: WALKIN.shiverSeconds,
          shoulder: WALKIN.shoulderSeconds,
          wedge: WALKIN.wedgeSeconds,
          defrost: WALKIN.defrostSeconds
        },
        chain: 'walkin',
        after: loopAfter('walk-in'),
        hooks: {
          ...walkin,
          // bursting out frozen he drops the milk: the soup still wants it (that milk run pays once)
          frozen: () => {
            walkin.frozen()
            burner.milkDropped()
          }
        }
      },
      // dropped while he was shut in or shouldering out (time up, a reset): the door opens, the wedge goes back
      dropped: () => {
        if (['shut', 'cold', 'open'].includes(chains.get('walkin').step)) chains.rearm('walkin', 'milk run dropped: door open again')
      }
    }),
    // Pantry Avalanche: empty tin -> dry storage -> bonk, or flour back to the tin
    'flour-run': flourRun({
      prep: PREP_STOP,
      storage: STORAGE_STOP,
      sackFace: SACK_FACE,
      seconds: {
        check: PANTRY.checkSeconds,
        scoop: PANTRY.scoopSeconds,
        reach: PANTRY.reachSeconds,
        push: PANTRY.pushSeconds,
        refill: PANTRY.refillSeconds,
        bonked: PANTRY.bonkedSeconds
      },
      speed: k.walkSpeed * PANTRY.speed,
      afterRefill: loopAfter('prep table'),
      afterBonk: loopAfter('dry storage'),
      pantry
    }),
    // Sink Flood: the puddle seen -> fetch the mop, mop, tap off, plug out, mop back
    'mop-run': toolChore({
      id: 'mop-run',
      tool: { stand: MOP_STOP, carry: MOP, grab: { anim: 'GrabMop', seconds: FLOOD_TIMING.grabMopSeconds }, stow: { anim: 'StowMop', seconds: FLOOD_TIMING.stowMopSeconds } },
      says: {
        fetch: 'WHO FLOODED MY FLOOR?! Where is my MOP...',
        fetchAgain: 'My MOP! I was getting my MOP!',
        work: 'Mop, mop, MOP...',
        workAgain: 'Back to the MOPPING!',
        stow: 'Back you go, mop.',
        stowAgain: 'Now... the mop goes BACK.'
      },
      work: MOP_WORK,
      mode: 'mop',
      jobs: [
        { act: 'Mop', anim: 'Mop', seconds: FLOOD_TIMING.mopSeconds, face: MOP_WORK.yaw, sweep: 25, says: 'Look at this MESS! Tsk tsk tsk...', start: flood.mopping, done: flood.floorDry },
        { act: 'TurnKnob', anim: 'TurnKnob', seconds: FLOOD_TIMING.offSeconds, face: DISH_PIT.yaw, says: 'And who left my TAP running?!', start: flood.tapOff, done: flood.tapIsOff },
        // (the clip is still called PullSponge in his GLB: he reaches into the sink, pinches and yanks; it used to be a sponge)
        { act: 'PullSponge', anim: 'PullSponge', seconds: FLOOD_TIMING.plugSeconds, face: DISH_PIT.yaw, says: 'Who PLUGGED my sink?! PESTS!', start: flood.unplug, done: () => !flood.plugged() }
      ],
      speed: k.walkSpeed * 1.2,
      loop: loopAfter('walk-in'),
      dropped: flood.mopDropped
    }),
    // Sink Flood: rung-up plates from the pass to the sink, blind
    'plate-run': carryRun({
      id: 'plate-run',
      carry: PLATES_CARRY,
      pick: { stand: PLATE_STOP, anim: 'PickStack', seconds: PLATES.pickSeconds, walkSays: 'Dirty dishes? Coming, COMING...', says: 'Ugh. Look at this PILE.' },
      drop: {
        stand: DISH_PIT,
        anim: 'SetDown',
        seconds: PLATES.dropSeconds,
        walkSays: "Dishes, dishes... I can't see a THING over these!",
        walkAnim: 'CarryStack',
        says: 'There. Soak, you filthy things.'
      },
      speed: k.walkSpeed,
      carrySpeed: k.walkSpeed * PLATES.carrySpeed,
      wanted: flood.platesWanted,
      picked: flood.picked,
      dropped: flood.dropped,
      abandoned: flood.platesDropped,
      loop: loopAfter('dish pit')
    }),
    // Oven Mitts: the timer rang (summon) -> his mitts' spot -> search, bare-handed grab (hit); or mitts on, safe
    'oven-run': ovenRun({
      mitts: MITTS_STOP,
      oven: OVEN_STOP,
      mittsCarry: MITTS_CARRY,
      seconds: { search: OVEN.searchSeconds, mittsOn: OVEN.mittsOnSeconds, take: OVEN.takeSeconds, hang: OVEN.hangSeconds, burn: OVEN.burnSeconds },
      speed: k.walkSpeed * OVEN.speed,
      chain: 'oven',
      after: loopAfter('range'),
      oven_: oven,
      dropped: () => {
        const step = chains.get('oven').step
        if (step === 'wearing' || step === 'serving') chains.rearm('oven', 'oven run dropped: mitts back on the line')
        else if (step === 'answering') chains.set('oven', { step: 'idle' }, 'oven run dropped')
      }
    }),
    // Oven Mitts: the mitts spotted in the sink -> carried back to the line (he can see where he's going)
    'mitts-back': carryRun({
      id: 'mitts-back',
      carry: MITTS_CARRY,
      blind: false,
      pick: { stand: DISH_PIT_STOP, anim: 'FishMitts', seconds: OVEN.fishSeconds, walkSays: 'Hm? What is THAT in my sink?', says: 'My MITTS?! Who put my mitts in the SINK?!' },
      drop: { stand: MITTS_STOP, anim: 'HangMitts', seconds: OVEN.hangSeconds, walkSays: 'Soggy mitts... TSK.', walkAnim: '', walkMode: 'return', says: 'There. Where they BELONG.' },
      speed: k.walkSpeed,
      carrySpeed: k.walkSpeed,
      wanted: oven.choreWanted,
      picked: oven.picked,
      dropped: oven.dropped,
      abandoned: () => {
        if (chains.get('oven').step === 'returning') chains.rearm('oven', 'mitts run dropped: mitts back on the line')
      },
      loop: loopAfter('range')
    }),
    // Pepper Sneeze: at the prep table; then straight on to the flour tin if the pantry wants him here
    'pepper-run': pepperRun({
      prep: PREP_STOP,
      millFace: MILL_FACE,
      panFace: PAN_FACE,
      seconds: {
        grind: PEPPER.grindSeconds,
        sneeze: PEPPER.sneezeSeconds,
        blind: PEPPER.blindSeconds,
        tighten: PEPPER.tightenSeconds,
        hook: PEPPER.hookSeconds,
        bonked: PEPPER.bonkedSeconds
      },
      chain: 'pepper',
      loop: loopAfter('prep table'),
      then: () => atStation('prep table', 'pepper') ?? undefined,
      pepper,
      dropped: () => {
        const v = chains.get('pepper')
        if (v.step === 'seasoning' || v.step === 'sneezing') chains.rearm('pepper', 'pepper run dropped')
      }
    }),

    // ---- After a hit (WISE_UP, ChainDef.tidy): he cleans up, grumbling, and the chain rests tidy and wise. The Sink
    // Flood's is its mop run ('mop-run' above). Each start() is safe to repeat (a resume re-runs it). ----
    'burner-tidy': tidyRun({
      id: 'burner-tidy',
      speed: k.walkSpeed,
      wanted: () => burner.messy(),
      loop: loopAfter('range'),
      jobs: [
        { stand: BURN_SPOT, act: 'Burner off', anim: 'TurnKnob', seconds: BURNER.offSeconds, says: 'OW, ow, ow... and OFF with you!', again: 'Now... that BURNER!', start: burner.tidyOff, done: () => !burner.messy() },
        { stand: RANGE_STOP, act: 'Fix the soup', anim: 'Stir', seconds: BURNER.stirSeconds, says: 'My SOUP... ruined. Fixed. Hmph.', start: () => {} }
      ]
    }),
    'pantry-tidy': tidyRun({
      id: 'pantry-tidy',
      speed: k.walkSpeed,
      wanted: () => ['fallen', 'refilling'].includes(chains.get('pantry').step),
      loop: loopAfter('prep table'),
      jobs: [
        {
          stand: STORAGE_STOP, act: 'Shelve it all', anim: 'PushBack', seconds: PANTRY.pushSeconds, again: 'Now... my SHELVES.',
          walkSays: 'My CANS! My FLOUR! All over my FLOOR!', says: 'Cans UP. Flour UP. Pests...',
          start: () => {
            if (chains.get('pantry').step === 'fallen') chains.set('pantry', { step: 'refilling', flags: 0, mess: '' }, 'he put the cans and the flour back')
          },
          done: () => chains.get('pantry').step !== 'fallen'
        },
        {
          stand: PREP_STOP, act: 'Refill the tin', anim: 'Refill', seconds: PANTRY.refillSeconds, walkSays: 'Flour, flour... my TIN.', says: 'A FULL tin. Try THAT again.',
          start: () => {
            if (chains.get('pantry').step === 'refilling') chains.rearm('pantry', 'he refilled his tin')
          },
          done: () => chains.get('pantry').step === 'full'
        }
      ]
    }),
    'oven-tidy': tidyRun({
      id: 'oven-tidy',
      speed: k.walkSpeed,
      wanted: () => {
        const v = chains.get('oven')
        return v.step === 'burnt' || (v.step === 'idle' && (v.flags & MITTS_HIDDEN) !== 0)
      },
      loop: loopAfter('dish pit'),
      jobs: [
        {
          stand: OVEN_STOP, act: 'Tray back', anim: 'TakeTray', seconds: OVEN.takeSeconds, again: 'My TRAY...',
          walkSays: 'My TRAY! On the FLOOR!', says: 'Back in the oven. Ow. OW.',
          start: () => {
            const v = chains.get('oven')
            if (v.step === 'burnt') chains.set('oven', { step: 'idle' }, 'he put the tray back in the oven')
          },
          done: () => chains.get('oven').step !== 'burnt'
        },
        {
          stand: DISH_PIT_STOP, act: 'Mitts out of the sink', anim: 'FishMitts', seconds: OVEN.fishSeconds, again: 'My MITTS...',
          walkSays: 'And WHERE are my mitts... the SINK?!', says: 'Soggy mitts. Back on the LINE.',
          start: () => {
            const v = chains.get('oven')
            if (v.flags & MITTS_HIDDEN) chains.set('oven', { flags: v.flags & ~MITTS_HIDDEN }, 'he fished his mitts out and hung them back')
          },
          done: () => (chains.get('oven').flags & MITTS_HIDDEN) === 0
        }
      ]
    }),
    'walkin-tidy': tidyRun({
      id: 'walkin-tidy',
      speed: k.walkSpeed,
      wanted: () => ['burst', 'kicked'].includes(chains.get('walkin').step),
      loop: loopAfter('walk-in'),
      jobs: [
        {
          stand: THERMO_STOP, act: 'Thermostat back', anim: 'TurnKnob', seconds: WALKIN.defrostSeconds, again: 'Now... that THERMOSTAT!',
          walkSays: 'B-b-brr... my THERMOSTAT!', says: 'Back to NORMAL. Pests!',
          start: () => {
            if (chains.get('walkin').step === 'burst') chains.set('walkin', { step: 'kicked' }, 'he set the thermostat back')
          },
          done: () => chains.get('walkin').step !== 'burst'
        },
        {
          stand: WEDGE_STOP, act: 'Wedge back', anim: 'PlaceWedge', seconds: WALKIN.wedgeSeconds, again: 'That WEDGE...',
          says: 'And the wedge STAYS there!',
          start: () => {
            if (chains.get('walkin').step === 'kicked') chains.rearm('walkin', 'he put the wedge back')
          },
          done: () => chains.get('walkin').step === 'wedged'
        }
      ]
    }),
    'pepper-tidy': tidyRun({
      id: 'pepper-tidy',
      speed: k.walkSpeed,
      wanted: () => {
        const v = chains.get('pepper')
        return v.step === 'fallen' || (v.step === 'ready' && (v.flags & (PAN_LOOSE | LID_LOOSE)) !== 0)
      },
      loop: loopAfter('prep table'),
      jobs: [
        {
          stand: PREP_STOP, act: 'Pan back', anim: 'HookBack', seconds: PEPPER.hookSeconds, again: 'My PAN...',
          walkSays: 'My HEAD... my PAN...', says: 'Back on your HOOK. And STAY there.',
          start: () => {
            const v = chains.get('pepper')
            if (v.step === 'fallen') chains.set('pepper', { step: 'ready', flags: v.flags & ~PAN_LOOSE }, 'he hung the pan back up')
          },
          done: () => {
            const v = chains.get('pepper')
            return v.step !== 'fallen' && (v.flags & PAN_LOOSE) === 0
          }
        },
        {
          stand: PREP_STOP, act: 'Lid tight', anim: 'TightenLid', seconds: PEPPER.tightenSeconds, says: 'And this lid... TIGHT.',
          start: () => {
            const v = chains.get('pepper')
            if (v.step === 'ready' && v.flags & LID_LOOSE) chains.set('pepper', { flags: v.flags & ~LID_LOOSE }, 'he tightened the pepper mill lid')
          },
          done: () => (chains.get('pepper').flags & LID_LOOSE) === 0
        }
      ]
    })
  }

  /** What a chain wants doing at this station right now (ChainDef.stops), if anything. skip: a chain to pass over.
   *  A chain he's wise to has no stops, unless it still serves another (the burner's soup sends him into the walk-in:
   *  ChainDef.servesWhenWise; its milk run then can't burn him, burnerHooks.isHot). */
  function atStation(label: string | undefined, skip?: string): Begin | null {
    if (!label) return null
    for (const def of CHAINS) {
      const v = chains.get(def.id)
      if (!chains.live(def.id) || def.id === skip) continue
      const stop = (def.stops ?? []).find((s) => s.station === label && s.when(v))
      if (stop && errands[stop.errand]) return { errand: errands[stop.errand], label: stop.at, says: stop.quiet ? '' : undefined }
    }
    return null
  }

  /** A chain calling him over right now (ChainDef.summon), if any. */
  function summoned(): (Begin & { chain: string }) | null {
    for (const def of CHAINS) {
      const v = chains.get(def.id)
      if (!def.summon || !chains.live(def.id) || !def.summon.when(v)) continue
      const e = errands[def.summon.errand]
      if (e) return { errand: e, label: def.summon.at, chain: def.id }
    }
    return null
  }

  const fixFor = (chainId: string, m: Mess): Errand =>
    fixErrand({
      id: `fix-${chainId}`,
      trip: m.fix,
      speed: k.walkSpeed * 1.2,
      still: () => chains.get(chainId).mess === m.id,
      clear: () => chains.fixed(chainId, m.id, m.fix.seconds),
      loop: loopAfter(m.fix.after),
      // he came for the flame but someone salted the soup meanwhile (burner on, salted): taste it now
      instead: chainId === 'burner' ? () => (burner.needsTaste() ? errands['milk-run'] : undefined) : undefined
    })

  // a flame burning when he gets to his range (the knob turned before he left for milk): off first, then the soup
  errands['flame-off'] = fixFor('burner', burnerDef.messes[0])

  /** A chain that paid and left its mess behind (ChainDef.tidy, wise chains only): his clean-up errand. */
  function tidyDue(): (Begin & { chain: string }) | null {
    for (const def of CHAINS) {
      const v = chains.get(def.id)
      if (v.off || !v.wise || !def.tidy || !def.tidy.when(v)) continue
      const e = errands[def.tidy.errand]
      if (e) return { errand: e, chain: def.id }
    }
    return null
  }

  /** The fight is over: lures that are going, and the oven timer's ring, stop (the rules don't tick any more). */
  function quiet(why: string) {
    lures.hush(why)
    const oven = chains.get('oven')
    if (!oven.off && (oven.step === 'ringing' || oven.step === 'answering')) chains.set('oven', { step: 'idle' }, why)
  }

  const choreFor = (c: Chore): Errand | undefined => errands[c.errand]

  /** A lure as an errand, built from where he is when he answers it. */
  const lureTrip = (p: Pending): Errand => {
    const plan = p.def.plan(p.v, { chef: k.chefAt() })
    return lureErrand({
      id: `lure-${p.id}`,
      trip: plan.trip,
      speed: k.walkSpeed * LURE.speed,
      still: () => lures.get(p.id).step === 'answering',
      done: () => lures.done(p.id),
      loop: loopAt(plan.then), // he walks on to that station and does whatever he'd do there
      fedUp: lures.fedUp,
      enough: { anim: 'Fume', seconds: LURE.enoughSeconds, says: LURE.enoughSays },
      then: plan.at ? () => atStation(plan.at) ?? undefined : undefined
    })
  }

  return { errands, atStation, summoned, fixFor, choreFor, lureTrip, tidyDue, quiet, burner, pantry, flood, walkin, oven, pepper }
}

export type ChainErrands = ReturnType<typeof createChainErrands>
