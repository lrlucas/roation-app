// Clasificación de lo que hace un Demonology dentro de la ventana de Dominion of
// Argus. Los arquetipos son EXCLUYENTES: cada jugador cae en uno y solo uno, así
// que los conteos del Top 20 suman el total de jugadores analizados.
import type { ArgusWindow } from './demoWarlockAnalyzerUtils';

export type ArgusArchetype =
  | 'dreadstalkers'
  | 'imploder'
  | 'mixed'
  | 'pure_hog'
  | 'empty'
  | 'no_apex';

export interface ArgusArchetypeInfo {
  key: ArgusArchetype;
  /** Etiqueta para la UI. */
  label: string;
  /** Qué regla lo define, para que el panel pueda explicarse solo. */
  description: string;
  color: string;
}

/** Orden en que se presentan los arquetipos (de más a menos activo). */
export const ARGUS_ARCHETYPE_ORDER: ArgusArchetype[] = [
  'dreadstalkers', 'imploder', 'mixed', 'pure_hog', 'empty', 'no_apex',
];

export const ARGUS_ARCHETYPES: Record<ArgusArchetype, ArgusArchetypeInfo> = {
  dreadstalkers: {
    key: 'dreadstalkers',
    label: 'Perrero',
    description: 'Invoca Dreadstalkers dentro de la ventana y no implosiona.',
    color: '#34d399',
  },
  imploder: {
    key: 'imploder',
    label: 'Imploder',
    description: 'Implosiona dentro de la ventana y no invoca Dreadstalkers.',
    color: '#fb923c',
  },
  mixed: {
    key: 'mixed',
    label: 'Mixto',
    description: 'Implosiona Y invoca Dreadstalkers dentro de la ventana.',
    color: '#a855f7',
  },
  pure_hog: {
    key: 'pure_hog',
    label: "Puro HoG + Demonbolt",
    description: 'Solo Hand of Gul\u2019dan y Demonbolt: ni Implosion ni Dreadstalkers.',
    color: '#38bdf8',
  },
  empty: {
    key: 'empty',
    label: 'Ventana vacía',
    description: 'Tiene la ventana pero no castea nada relevante dentro (muerte, movimiento).',
    color: '#64748b',
  },
  no_apex: {
    key: 'no_apex',
    label: 'Sin la Apex',
    description: 'El log no registra ninguna ventana de Dominion of Argus.',
    color: '#475569',
  },
};

/** Totales de casts (y demonios) sumados sobre un conjunto de ventanas. */
export interface ArgusCastTotals {
  handOfGuldan: number;
  callDreadstalkers: number;
  implosion: number;
  demonbolt: number;
  shadowBolt: number;
  infernalBolt: number;
  tyrant: number;
  demons: number;
}

const ZERO_TOTALS: ArgusCastTotals = {
  handOfGuldan: 0,
  callDreadstalkers: 0,
  implosion: 0,
  demonbolt: 0,
  shadowBolt: 0,
  infernalBolt: 0,
  tyrant: 0,
  demons: 0,
};

export function sumArgusWindows(windows: ArgusWindow[]): ArgusCastTotals {
  return windows.reduce<ArgusCastTotals>((acc, w) => ({
    handOfGuldan: acc.handOfGuldan + w.handOfGuldan,
    callDreadstalkers: acc.callDreadstalkers + w.callDreadstalkers,
    implosion: acc.implosion + w.implosion,
    demonbolt: acc.demonbolt + w.demonbolt,
    shadowBolt: acc.shadowBolt + w.shadowBolt,
    infernalBolt: acc.infernalBolt + w.infernalBolt,
    tyrant: acc.tyrant + w.tyrant,
    demons: acc.demons + w.demons.total,
  }), { ...ZERO_TOTALS });
}

function divideTotals(t: ArgusCastTotals, divisor: number): ArgusCastTotals {
  if (divisor <= 0) return { ...ZERO_TOTALS };
  const round = (n: number) => Number((n / divisor).toFixed(2));
  return {
    handOfGuldan: round(t.handOfGuldan),
    callDreadstalkers: round(t.callDreadstalkers),
    implosion: round(t.implosion),
    demonbolt: round(t.demonbolt),
    shadowBolt: round(t.shadowBolt),
    infernalBolt: round(t.infernalBolt),
    tyrant: round(t.tyrant),
    demons: round(t.demons),
  };
}

/**
 * Arquetipo de un jugador, decidido sobre el TOTAL de todas sus ventanas (no
 * ventana a ventana). Un jugador que implosiona en una ventana y saca perros en
 * otra es «Mixto», que es la lectura honesta de su plan de ventana.
 */
export function classifyArgusArchetype(windows: ArgusWindow[]): ArgusArchetype {
  if (windows.length === 0) return 'no_apex';
  const t = sumArgusWindows(windows);
  const dogs = t.callDreadstalkers > 0;
  const impl = t.implosion > 0;
  if (dogs && impl) return 'mixed';
  if (impl) return 'imploder';
  if (dogs) return 'dreadstalkers';
  if (t.handOfGuldan > 0 || t.demonbolt > 0) return 'pure_hog';
  return 'empty';
}

/** Un parse del Top 20 ya analizado. */
export interface ArgusPlayerResult {
  /** Posición en el ranking de WCL (1-indexada). */
  rank: number;
  name: string;
  realm: string;
  region: string;
  reportCode: string;
  fightID: number;
  /** Valor del ranking (DPS). */
  amount: number;
  ilvl: number;
  durationMs: number;
  windows: ArgusWindow[];
  totals: ArgusCastTotals;
  /** Promedio por ventana — comparable entre pulls de distinta duración. */
  perWindow: ArgusCastTotals;
  archetype: ArgusArchetype;
  /** El log registró al menos una ventana del buff. */
  hasApex: boolean;
}

export function buildArgusPlayerResult(
  base: Omit<ArgusPlayerResult, 'totals' | 'perWindow' | 'archetype' | 'hasApex'>,
): ArgusPlayerResult {
  const totals = sumArgusWindows(base.windows);
  return {
    ...base,
    totals,
    perWindow: divideTotals(totals, base.windows.length),
    archetype: classifyArgusArchetype(base.windows),
    hasApex: base.windows.length > 0,
  };
}

/**
 * Conteos de presencia en el formato «X de 20 hacen esto». Son la respuesta
 * directa a «cuántos invocaron perros», y a diferencia de los arquetipos NO son
 * excluyentes: un jugador puede contar en varios.
 *
 * La variante `...Always` (lo hace en TODAS sus ventanas, no solo en alguna) es
 * la que de verdad separa: en el Top 20 casi todos hacen todo al menos una vez.
 */
export interface ArgusBehaviorCounts {
  dreadstalkers: number;
  dreadstalkersAlways: number;
  implosion: number;
  implosionAlways: number;
  /** Ni Implosion ni Dreadstalkers en ninguna de sus ventanas. */
  pureHog: number;
  /** Mete el Summon Demonic Tyrant dentro de la ventana al menos una vez. */
  tyrantAligned: number;
  tyrantAlignedAlways: number;
}

export interface ArgusArchetypeSummary {
  /** Parses analizados con éxito. */
  total: number;
  /** Cuántos de ellos registran la Apex. */
  withApex: number;
  /** Suma de ventanas de Dominion of Argus de todos los parses. */
  totalWindows: number;
  /** Reparto por arquetipo. Suma `total`. */
  counts: Record<ArgusArchetype, number>;
  /** Promedio por ventana sobre todos los jugadores que tienen la Apex. */
  avgPerWindow: ArgusCastTotals;
  /** Conteos «X de N» por comportamiento (no excluyentes). */
  behaviors: ArgusBehaviorCounts;
  /** Mediana de casts por ventana del grupo, para comparar a cada jugador. */
  medianPerWindow: ArgusCastTotals;
  /**
   * True si TODOS los jugadores cayeron en el mismo arquetipo. Pasa siempre en
   * el Top 20 (todos implosionan y sacan perros en casi todas las ventanas), y
   * es en sí mismo el dato: a ese nivel la ventana se juega igual y lo que
   * distingue es la intensidad, no el repertorio.
   */
  degenerate: boolean;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Number(m.toFixed(2));
}

function medianTotals(players: ArgusPlayerResult[]): ArgusCastTotals {
  const keys = Object.keys(ZERO_TOTALS) as (keyof ArgusCastTotals)[];
  const out = { ...ZERO_TOTALS };
  keys.forEach(k => {
    out[k] = median(players.map(p => p.perWindow[k]));
  });
  return out;
}

function countBehaviors(players: ArgusPlayerResult[]): ArgusBehaviorCounts {
  const withApex = players.filter(p => p.hasApex);
  const some = (p: ArgusPlayerResult, pick: (w: ArgusWindow) => number) => p.windows.some(w => pick(w) > 0);
  const every = (p: ArgusPlayerResult, pick: (w: ArgusWindow) => number) => p.windows.every(w => pick(w) > 0);
  return {
    dreadstalkers: withApex.filter(p => some(p, w => w.callDreadstalkers)).length,
    dreadstalkersAlways: withApex.filter(p => every(p, w => w.callDreadstalkers)).length,
    implosion: withApex.filter(p => some(p, w => w.implosion)).length,
    implosionAlways: withApex.filter(p => every(p, w => w.implosion)).length,
    pureHog: withApex.filter(p => !some(p, w => w.callDreadstalkers) && !some(p, w => w.implosion)).length,
    tyrantAligned: withApex.filter(p => some(p, w => w.tyrant)).length,
    tyrantAlignedAlways: withApex.filter(p => every(p, w => w.tyrant)).length,
  };
}

export function summarizeArgusPlayers(players: ArgusPlayerResult[]): ArgusArchetypeSummary {
  const counts = ARGUS_ARCHETYPE_ORDER.reduce((acc, key) => {
    acc[key] = 0;
    return acc;
  }, {} as Record<ArgusArchetype, number>);

  let totalWindows = 0;
  const grandTotal = { ...ZERO_TOTALS };

  players.forEach(p => {
    counts[p.archetype]++;
    totalWindows += p.windows.length;
    (Object.keys(grandTotal) as (keyof ArgusCastTotals)[]).forEach(k => {
      grandTotal[k] += p.totals[k];
    });
  });

  const present = ARGUS_ARCHETYPE_ORDER.filter(k => counts[k] > 0);
  const withApex = players.filter(p => p.hasApex);

  return {
    total: players.length,
    withApex: withApex.length,
    totalWindows,
    counts,
    // Por ventana, no por jugador: así un pull largo con 5 ventanas no pesa lo
    // mismo que uno corto con 2 al comparar el contenido de la ventana.
    avgPerWindow: divideTotals(grandTotal, totalWindows),
    behaviors: countBehaviors(players),
    medianPerWindow: medianTotals(withApex),
    degenerate: players.length > 1 && present.length === 1,
  };
}
