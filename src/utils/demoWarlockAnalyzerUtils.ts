// Demonology Warlock metric analyzer. IDs verified against a live Midnight log
// (probe). Mirrors the structure of the Unholy DK analyzer.
import type { CombinedEvents } from './unholyDkAnalyzerUtils';

export interface DemoMetrics {
  ability_uptime: number;
  soul_shard_overcap: number;
  demonic_core_waste: number;
  cooldown_efficiency: number;
  tyrant_cast_count: number;
  dreadstalkers_cast_count: number;
  tyrant_hog_casts: number;
  tyrant_demons_active: number;
  hand_of_guldan_cast_count: number;
  argus_windows: number;
  argus_hog_casts: number;
  argus_implosion_casts: number;
  argus_dreadstalkers_casts: number;
  argus_demons_summoned: number;
  [key: string]: number;
}

export const DEMO_SPELL_IDS = {
  demonic_core_buff: 264173, // proc, caps at 4 stacks
  summon_demonic_tyrant: 265187, // cast + buff (20s)
  call_dreadstalkers: 104316,
  hand_of_guldan: 105174,
  demonbolt: 264178, // consumes a Demonic Core
  implosion: 196277,
  shadow_bolt: 686,
  infernal_bolt: 434506,
  /** Buff de la Apex "Dominion of Argus" (25s). Verificado en log real de S2. */
  dominion_of_argus: 1276166,
};

// Pet summon ability ids that count as "demons" for the Tyrant window.
const WILD_IMP_SUMMONS = [104317, 279910];
const DREADSTALKER_SUMMONS = [193331, 193332];
const DEMON_SUMMON_IDS = [...WILD_IMP_SUMMONS, ...DREADSTALKER_SUMMONS];

/** Demonios de talentos de héroe (Diabolist: Overlord / Mother of Chaos / Pit Lord;
 *  Soul Harvester: Gloomhound; Grimoire: Imp Lord). */
const HERO_DEMON_SUMMONS = [428571, 428565, 434400, 455465, 1276452];
/** Demonios que invoca la propia Dominion of Argus (uno por cada 2 Hand of Gul'dan). */
const ARGUS_DEMON_SUMMONS = [1276283, 1276182, 1282501, 1282502];
/** El propio Tyrant aparece en el stream de Summons; no es un demonio de la ventana. */
const TYRANT_SUMMON = 265187;

const SOUL_SHARD_RESOURCE_TYPE = 7; // emits resourcechange with a `waste` field
const DEMONIC_CORE_MAX = 4;
const TYRANT_CD_MS = 60000;
const DREADSTALKERS_CD_MS = 20000;
const TYRANT_WINDOW_MS = 20000;
const DEMON_SETUP_LEAD_MS = 5000; // demons summoned shortly before the Tyrant cast still count
// Casters have ~2-2.5s hardcasts; a 3s grace absorbs cast time and only flags real
// stops (movement/death), unlike the 1.5s grace used for instant-cast melee specs.
const UPTIME_GAP_GRACE_MS = 3000;
const CORE_SPENDER_TOLERANCE_MS = 500;

const EMPTY: DemoMetrics = {
  ability_uptime: 0,
  soul_shard_overcap: 0,
  demonic_core_waste: 0,
  cooldown_efficiency: 0,
  tyrant_cast_count: 0,
  dreadstalkers_cast_count: 0,
  tyrant_hog_casts: 0,
  tyrant_demons_active: 0,
  hand_of_guldan_cast_count: 0,
  argus_windows: 0,
  argus_hog_casts: 0,
  argus_implosion_casts: 0,
  argus_dreadstalkers_casts: 0,
  argus_demons_summoned: 0,
};

/**
 * Streams que realmente necesita el análisis de la ventana de Argus: Casts para
 * contar hechizos, Buffs para delimitar la ventana y Summons para los demonios.
 *
 * Es un subconjunto de `CombinedEvents`, así que acepta tanto el fetch completo
 * (`fetchPlayerEvents`) como el liviano (`fetchArgusEvents`), que no baja
 * Debuffs ni DamageDone para no multiplicar el coste por 20 parses.
 */
export type ArgusSourceEvents = Pick<CombinedEvents, 'casts' | 'buffs' | 'summons'>;

/** Desglose de demonios invocados dentro de una ventana de Dominion of Argus. */
export interface ArgusWindowDemons {
  wildImps: number;
  dreadstalkers: number;
  /** Diabolist / Soul Harvester / Grimoire. */
  hero: number;
  /** Los que invoca la propia Dominion of Argus. */
  argus: number;
  /** Summons no catalogados (IDs nuevos de un parche futuro): se cuentan igual. */
  other: number;
  total: number;
}

/** Una ventana del buff Dominion of Argus con todo lo ocurrido dentro. */
export interface ArgusWindow {
  /** 1-indexado, en orden cronológico. */
  index: number;
  /** Inicio relativo al comienzo de la pelea, en ms. */
  startOffsetMs: number;
  durationMs: number;
  /** True si la ventana seguía activa al acabar la pelea (o ya activa al empezar). */
  truncated: boolean;
  handOfGuldan: number;
  implosion: number;
  callDreadstalkers: number;
  /** Demonbolt: el gasto de Demonic Core dentro de la ventana. */
  demonbolt: number;
  /** Relleno sin recurso. Infernal Bolt reemplaza a Shadow Bolt con Diabolist. */
  shadowBolt: number;
  infernalBolt: number;
  /** Summon Demonic Tyrant casteado dentro de la ventana (solapar es lo ideal). */
  tyrant: number;
  demons: ArgusWindowDemons;
}

function classifySummon(abilityGameID: number): keyof Omit<ArgusWindowDemons, 'total'> | null {
  if (abilityGameID === TYRANT_SUMMON) return null; // el propio Tyrant no cuenta
  if (WILD_IMP_SUMMONS.includes(abilityGameID)) return 'wildImps';
  if (DREADSTALKER_SUMMONS.includes(abilityGameID)) return 'dreadstalkers';
  if (HERO_DEMON_SUMMONS.includes(abilityGameID)) return 'hero';
  if (ARGUS_DEMON_SUMMONS.includes(abilityGameID)) return 'argus';
  return 'other';
}

/**
 * Ventanas del buff Dominion of Argus (Apex, 25s) con el conteo de Hand of Gul'dan,
 * Implosion, Call Dreadstalkers y demonios invocados dentro de cada una.
 *
 * La ventana se lee del propio buff (applybuff → removebuff) en vez de estimarse
 * desde el cast, así que refleja la duración real incluidas extensiones o cortes
 * por muerte. Un warlock sin la Apex simplemente no tiene el buff → array vacío.
 */
export function analyzeArgusWindows(
  events: ArgusSourceEvents,
  fightStartTime: number,
  fightEndTime: number,
): ArgusWindow[] {
  const buffs = (events.buffs || [])
    .filter(e => e.abilityGameID === DEMO_SPELL_IDS.dominion_of_argus)
    .sort((a, b) => a.timestamp - b.timestamp);
  if (buffs.length === 0) return [];

  // 1) Delimitar ventanas. Los eventos de stack (applybuffstack/removebuffstack)
  //    ocurren dentro de una ventana ya abierta y no la abren ni la cierran.
  const ranges: { start: number; end: number; truncated: boolean }[] = [];
  let open: { start: number; truncated: boolean } | null = null;
  for (const e of buffs) {
    if (e.type === 'applybuff' || e.type === 'refreshbuff') {
      if (!open) open = { start: e.timestamp, truncated: false };
    } else if (e.type === 'removebuff') {
      // removebuff sin applybuff previo ⇒ el buff ya estaba activo al empezar la pelea.
      const start = open ? open.start : fightStartTime;
      ranges.push({ start, end: e.timestamp, truncated: !open });
      open = null;
    }
  }
  // Ventana aún activa al acabar la pelea (wipe o kill dentro de la ventana).
  if (open) ranges.push({ start: open.start, end: fightEndTime, truncated: true });

  // 2) Contar lo que cae dentro de cada ventana.
  const casts = (events.casts || []).filter(e => e.type === 'cast');
  const summons = events.summons || [];

  return ranges.map((r, i) => {
    const inRange = (ts: number) => ts >= r.start && ts <= r.end;
    const countCasts = (id: number) =>
      casts.filter(c => c.abilityGameID === id && inRange(c.timestamp)).length;

    const demons: ArgusWindowDemons = {
      wildImps: 0, dreadstalkers: 0, hero: 0, argus: 0, other: 0, total: 0,
    };
    for (const s of summons) {
      if (!inRange(s.timestamp)) continue;
      const bucket = classifySummon(s.abilityGameID);
      if (!bucket) continue;
      demons[bucket]++;
      demons.total++;
    }

    return {
      index: i + 1,
      startOffsetMs: Math.max(0, r.start - fightStartTime),
      durationMs: Math.max(0, r.end - r.start),
      truncated: r.truncated,
      handOfGuldan: countCasts(DEMO_SPELL_IDS.hand_of_guldan),
      callDreadstalkers: countCasts(DEMO_SPELL_IDS.call_dreadstalkers),
      implosion: countCasts(DEMO_SPELL_IDS.implosion),
      demonbolt: countCasts(DEMO_SPELL_IDS.demonbolt),
      shadowBolt: countCasts(DEMO_SPELL_IDS.shadow_bolt),
      infernalBolt: countCasts(DEMO_SPELL_IDS.infernal_bolt),
      tyrant: countCasts(DEMO_SPELL_IDS.summon_demonic_tyrant),
      demons,
    };
  });
}

export function analyzeDemoMetrics(
  events: CombinedEvents,
  fightStartTime: number,
  fightEndTime: number,
): DemoMetrics {
  const fightDurationMs = fightEndTime - fightStartTime;
  if (fightDurationMs <= 0) return { ...EMPTY };

  // Only completed casts. Warlock has hardcast spells, whose Casts stream carries
  // both `begincast` and `cast` for the same ability — counting both double-counts.
  const sortedCasts = [...(events.casts || [])]
    .filter(e => e.type === 'cast')
    .sort((a, b) => a.timestamp - b.timestamp);

  // 1. ability_uptime — active casting coverage. Gaps between completed casts that
  // exceed the caster grace (cast time + GCD) count as real downtime.
  let downtime = 0;
  if (sortedCasts.length > 0) {
    const firstGap = sortedCasts[0].timestamp - fightStartTime;
    if (firstGap > UPTIME_GAP_GRACE_MS) downtime += firstGap - UPTIME_GAP_GRACE_MS;
    for (let i = 1; i < sortedCasts.length; i++) {
      const gap = sortedCasts[i].timestamp - sortedCasts[i - 1].timestamp;
      if (gap > UPTIME_GAP_GRACE_MS) downtime += gap - UPTIME_GAP_GRACE_MS;
    }
    const lastGap = fightEndTime - sortedCasts[sortedCasts.length - 1].timestamp;
    if (lastGap > UPTIME_GAP_GRACE_MS) downtime += lastGap - UPTIME_GAP_GRACE_MS;
  } else {
    downtime = fightDurationMs;
  }
  const ability_uptime = Number(
    Math.max(0, Math.min(100, ((fightDurationMs - downtime) / fightDurationMs) * 100)).toFixed(1),
  );

  // 2. soul_shard_overcap — % of Soul Power lost to overcap (waste field on type 7).
  let shardGained = 0;
  let shardWasted = 0;
  (events.resources || []).forEach(e => {
    if (e.resourceChangeType === SOUL_SHARD_RESOURCE_TYPE) {
      shardGained += e.resourceChange || 0;
      shardWasted += e.waste || 0;
    }
  });
  const soul_shard_overcap = (shardGained + shardWasted) > 0
    ? Number(((shardWasted / (shardGained + shardWasted)) * 100).toFixed(1))
    : 0;

  // 3. demonic_core_waste — % of Demonic Core procs wasted (overwritten at cap or
  // expired). Mirrors Sudden Doom; Demonbolt is the consumer.
  const coreBuffs = (events.buffs || [])
    .filter(e => e.abilityGameID === DEMO_SPELL_IDS.demonic_core_buff)
    .sort((a, b) => a.timestamp - b.timestamp);
  const demonboltCasts = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.demonbolt);
  const demonboltNear = (ts: number) =>
    demonboltCasts.some(c => Math.abs(c.timestamp - ts) <= CORE_SPENDER_TOLERANCE_MS);

  let coreTotal = 0;
  let coreWasted = 0;
  let coreStacks = 0;
  coreBuffs.forEach(e => {
    switch (e.type) {
      case 'applybuff':
        coreTotal++;
        coreStacks = 1;
        break;
      case 'applybuffstack': {
        const ns = e.stack || coreStacks + 1;
        coreTotal += Math.max(0, ns - coreStacks);
        coreStacks = ns;
        break;
      }
      case 'refreshbuff':
        if (coreStacks >= DEMONIC_CORE_MAX) {
          coreTotal++;
          coreWasted++;
        }
        break;
      case 'removebuffstack':
        if (!demonboltNear(e.timestamp)) coreWasted++;
        coreStacks = e.stack ?? Math.max(0, coreStacks - 1);
        break;
      case 'removebuff':
        if (demonboltNear(e.timestamp)) coreWasted += Math.max(0, coreStacks - 1);
        else coreWasted += Math.max(1, coreStacks);
        coreStacks = 0;
        break;
    }
  });
  coreWasted += coreStacks; // procs still active at fight end expire
  const demonic_core_waste = coreTotal > 0
    ? Number(((coreWasted / coreTotal) * 100).toFixed(1))
    : 0;

  // 4-5. Cooldown counts + efficiency (Summon Demonic Tyrant 60s, Call Dreadstalkers 20s).
  const tyrant_cast_count = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.summon_demonic_tyrant).length;
  const dreadstalkers_cast_count = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.call_dreadstalkers).length;
  const hand_of_guldan_cast_count = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.hand_of_guldan).length;

  const cdEff = (actual: number, baseCdMs: number) => {
    const maxPossible = Math.floor(fightDurationMs / baseCdMs) + 1;
    return Math.min(100, (actual / maxPossible) * 100);
  };
  const cooldown_efficiency = Number(
    ((cdEff(tyrant_cast_count, TYRANT_CD_MS) + cdEff(dreadstalkers_cast_count, DREADSTALKERS_CD_MS)) / 2).toFixed(1),
  );

  // 6-7. Tyrant window quality. Build windows from the Tyrant buff (cast + 20s fallback).
  const tyrantCasts = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.summon_demonic_tyrant);
  const hogCasts = sortedCasts.filter(c => c.abilityGameID === DEMO_SPELL_IDS.hand_of_guldan);
  const summons = events.summons || [];

  let hogInWindows = 0;
  let demonsInWindows = 0;
  tyrantCasts.forEach(t => {
    const winStart = t.timestamp;
    const winEnd = t.timestamp + TYRANT_WINDOW_MS;
    hogInWindows += hogCasts.filter(h => h.timestamp >= winStart && h.timestamp <= winEnd).length;
    // Demons fed into the window: summoned from shortly before the cast through its duration.
    demonsInWindows += summons.filter(
      s => DEMON_SUMMON_IDS.includes(s.abilityGameID) &&
        s.timestamp >= winStart - DEMON_SETUP_LEAD_MS &&
        s.timestamp <= winEnd,
    ).length;
  });
  const tyrant_hog_casts = tyrantCasts.length > 0
    ? Number((hogInWindows / tyrantCasts.length).toFixed(1))
    : 0;
  const tyrant_demons_active = tyrantCasts.length > 0
    ? Number((demonsInWindows / tyrantCasts.length).toFixed(1))
    : 0;

  // 8. Ventanas de Dominion of Argus (Apex, 25s). Las métricas son promedios por
  // ventana para que sean comparables entre peleas de distinta duración; quedan a 0
  // cuando el jugador no lleva la Apex (marcadas como "sin datos" en la UI).
  const argusWindows = analyzeArgusWindows(events, fightStartTime, fightEndTime);
  const argus_windows = argusWindows.length;
  const perWindow = (total: number) =>
    argus_windows > 0 ? Number((total / argus_windows).toFixed(1)) : 0;
  const sum = (pick: (w: ArgusWindow) => number) =>
    argusWindows.reduce((acc, w) => acc + pick(w), 0);

  return {
    ability_uptime,
    soul_shard_overcap,
    demonic_core_waste,
    cooldown_efficiency,
    tyrant_cast_count,
    dreadstalkers_cast_count,
    tyrant_hog_casts,
    tyrant_demons_active,
    hand_of_guldan_cast_count,
    argus_windows,
    argus_hog_casts: perWindow(sum(w => w.handOfGuldan)),
    argus_implosion_casts: perWindow(sum(w => w.implosion)),
    argus_dreadstalkers_casts: perWindow(sum(w => w.callDreadstalkers)),
    argus_demons_summoned: perWindow(sum(w => w.demons.total)),
  };
}
