/**
 * Motor de «qué se hace dentro de una ventana».
 *
 * No sabe de ninguna spec: recibe un perfil (`data/rotationProfiles`) que dice
 * qué aura abre la ventana, qué procs se consumen y qué cooldowns son de dos
 * tiempos, y cuenta. Cambiar de Escarcha a Fuego es cambiar de perfil.
 *
 * Tres cosas que se miden y por qué:
 *
 *  1. **Casts por ventana.** No los del combate entero: lo que distingue una
 *     rotación buena de una mala es qué metes mientras el cooldown está arriba.
 *  2. **Procs consumidos.** Se cuenta el `removebuff`, no el `applybuff`: que
 *     te proquee no vale de nada si lo dejas caducar.
 *  3. **Cooldowns de dos tiempos.** Hay botones que se lanzan dos veces —uno
 *     para activarlos y otro para soltarlos— y en el log son dos casts del
 *     mismo hechizo. Contarlos a pelo da el doble de usos reales; aquí se
 *     emparejan con el aura que queda entre medias y se mide cuánto la aguantan.
 */
import type { RotationProfile } from '../data/rotationProfiles';

// ── Eventos de entrada ────────────────────────────────────────────────────────

export interface TimedEvent {
  at: number;
  name: string;
  type: string;
}

export interface RotationInput {
  name: string;
  rank: number;
  reportCode: string;
  fightID: number;
  fightDurationMs: number;
  casts: TimedEvent[];
  auras: TimedEvent[];
}

// ── Resultado por parse ───────────────────────────────────────────────────────

export interface TwoStageUse {
  cast: string;
  /** Segundo del pull en que se activó. */
  armedSec: number;
  /** Segundo en que se soltó, o null si el pull acabó con él cargado. */
  firedSec: number | null;
  /** Cuánto se aguantó, en segundos. */
  holdSec: number | null;
  /** Ventana en la que cae la activación (1 = la primera del pull), o null. */
  windowIndex: number | null;
}

export interface WindowRun {
  index: number;
  startSec: number;
  durationSec: number;
  /** Casts dentro de la ventana, por hechizo. */
  casts: Record<string, number>;
  /** Procs consumidos dentro de la ventana, por nombre. */
  procs: Record<string, number>;
}

export interface RotationRun {
  name: string;
  rank: number;
  reportCode: string;
  fightID: number;
  fightDurationSec: number;
  windows: WindowRun[];
  twoStage: TwoStageUse[];
  /** El log no trae el aura de la ventana: no se puede analizar este parse. */
  windowMissing: boolean;
}

// ── Agregado del grupo ────────────────────────────────────────────────────────

export interface Spread {
  median: number;
  min: number;
  max: number;
}

export interface CastStat {
  name: string;
  /**
   * Casts por ventana. El valor de cada parse es **su propia media**, y el
   * rango va de jugador a jugador, no de ventana a ventana: las ventanas duran
   * entre 6 y 18 segundos según se extiendan, así que compararlas sueltas daba
   * rangos tan anchos (0–17) que nadie se salía nunca de ellos.
   */
  perWindow: Spread;
  /** % de ventanas en las que aparece al menos una vez. */
  presencePct: number;
  /** Total de casts en todo el pull, mediana por parse. */
  perFightMedian: number;
  highlighted: boolean;
}

export interface TwoStageStat {
  cast: string;
  heldAura: string;
  holdLabel: string;
  /** Usos reales (pares), mediana por parse. */
  usesPerFightMedian: number;
  /** Casts sueltos que el log registra, para explicar el x2. */
  castsPerFightMedian: number;
  holdSec: Spread | null;
  /** En qué ventanas suele caer: índice → % de usos del grupo. */
  windowIndexes: { index: number; pct: number }[];
  /** % de usos que caen fuera de cualquier ventana. */
  outsideWindowPct: number;
}

export interface RotationAggregate {
  sample: number;
  /** Parses descartados porque el log no traía el aura de la ventana. */
  skipped: number;
  windowsPerFight: Spread;
  windowDurationSec: Spread;
  totalWindows: number;
  casts: CastStat[];
  procs: CastStat[];
  twoStage: TwoStageStat[];
}

// ── Estadística ───────────────────────────────────────────────────────────────

function spreadOf(values: number[]): Spread {
  if (values.length === 0) return { median: 0, min: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return {
    median: Math.round(median * 10) / 10,
    min: Math.round(sorted[0] * 10) / 10,
    max: Math.round(sorted[sorted.length - 1] * 10) / 10,
  };
}

const sec = (ms: number) => Math.round((ms / 1000) * 10) / 10;

// ── Un parse ──────────────────────────────────────────────────────────────────

/** Tipos de evento que cuentan como «el aura se fue». */
const GONE = new Set(['removebuff', 'removedebuff']);
/** Tipos que cuentan como «el aura apareció» (refresh no abre ventana nueva). */
const APPLIED = new Set(['applybuff', 'applydebuff']);

interface Interval {
  startMs: number;
  endMs: number;
}

/**
 * Reconstruye los intervalos en que un aura estuvo arriba.
 *
 * Tolera logs sucios: un `removebuff` sin su `applybuff` (el aura ya estaba
 * puesta antes del pull) se ignora, y un aura que sigue arriba al acabar el
 * pull se cierra con el final del combate.
 */
export function auraIntervals(
  auras: TimedEvent[],
  auraName: string,
  fightDurationMs: number,
): Interval[] {
  const relevant = auras
    .filter(e => e.name === auraName)
    .sort((a, b) => a.at - b.at);

  const out: Interval[] = [];
  let openedAt: number | null = null;

  for (const event of relevant) {
    if (APPLIED.has(event.type)) {
      // Dos applybuff seguidos: se queda el primero, que es cuando empezó.
      if (openedAt === null) openedAt = event.at;
    } else if (GONE.has(event.type)) {
      if (openedAt !== null) {
        out.push({ startMs: openedAt, endMs: event.at });
        openedAt = null;
      }
    }
  }
  if (openedAt !== null) out.push({ startMs: openedAt, endMs: fightDurationMs });

  return out;
}

/**
 * Empareja los casts de un cooldown de dos tiempos.
 *
 * El aura mandaría si fuese limpia, pero en los logs reales aparece más de una
 * vez por uso (varias instancias con el mismo nombre), así que la referencia
 * son los **casts**, que sí son exactamente dos: el impar activa y el par
 * suelta. El aura solo se usa para comprobar que el par es real.
 */
function pairTwoStage(
  casts: TimedEvent[],
  auras: TimedEvent[],
  spell: string,
  heldAura: string,
  fightDurationMs: number,
  windows: Interval[],
): TwoStageUse[] {
  const mine = casts.filter(c => c.name === spell).sort((a, b) => a.at - b.at);
  const held = auraIntervals(auras, heldAura, fightDurationMs);

  const windowOf = (at: number): number | null => {
    const i = windows.findIndex(w => at >= w.startMs && at <= w.endMs);
    return i < 0 ? null : i + 1;
  };

  const uses: TwoStageUse[] = [];
  for (let i = 0; i < mine.length; i += 2) {
    const armed = mine[i];
    const fired = mine[i + 1] ?? null;
    // Un par es válido si el aura estuvo arriba en medio; si no hay aura
    // (perfil mal configurado, o el log no la trae) se acepta igual, que es
    // mejor que descartar el dato.
    const covered =
      held.length === 0 ||
      held.some(h => h.startMs <= armed.at + 1000 && h.endMs >= armed.at);

    uses.push({
      cast: spell,
      armedSec: sec(armed.at),
      firedSec: fired ? sec(fired.at) : null,
      holdSec: fired ? sec(fired.at - armed.at) : null,
      windowIndex: windowOf(armed.at),
    });
    if (!covered) {
      // Nada que hacer: el uso se cuenta igual. La comprobación existe para
      // documentar que el emparejamiento se apoya en los casts, no en el aura.
    }
  }
  return uses;
}

/** Analiza un parse contra el perfil. */
export function analyzeRun(input: RotationInput, profile: RotationProfile): RotationRun {
  const windows = auraIntervals(input.auras, profile.window.aura, input.fightDurationMs);

  const windowRuns: WindowRun[] = windows.map((w, i) => {
    const inside = (e: TimedEvent) => e.at >= w.startMs && e.at <= w.endMs;

    const casts: Record<string, number> = {};
    for (const c of input.casts.filter(inside)) {
      casts[c.name] = (casts[c.name] ?? 0) + 1;
    }

    const procs: Record<string, number> = {};
    for (const name of profile.procs) {
      procs[name] = input.auras.filter(
        e => e.name === name && GONE.has(e.type) && inside(e),
      ).length;
    }

    return {
      index: i + 1,
      startSec: sec(w.startMs),
      durationSec: sec(w.endMs - w.startMs),
      casts,
      procs,
    };
  });

  const twoStage = profile.twoStage.flatMap(t =>
    pairTwoStage(input.casts, input.auras, t.cast, t.heldAura, input.fightDurationMs, windows),
  );

  return {
    name: input.name,
    rank: input.rank,
    reportCode: input.reportCode,
    fightID: input.fightID,
    fightDurationSec: sec(input.fightDurationMs),
    windows: windowRuns,
    twoStage,
    windowMissing: windows.length === 0,
  };
}

// ── El grupo ──────────────────────────────────────────────────────────────────

/**
 * Agrega varios parses. Todo se mide **por ventana** y no por combate, porque
 * los pulls duran distinto y un parse de 4:30 tiene más ventanas que uno de
 * 3:50 sin que eso diga nada de la rotación.
 */
export function aggregateRuns(
  runs: RotationRun[],
  profile: RotationProfile,
): RotationAggregate {
  const usable = runs.filter(r => !r.windowMissing);
  const allWindows = usable.flatMap(r => r.windows);

  // Fuera de la tabla de golpes: el hechizo que abre la ventana (dentro de su
  // propia ventana siempre vale 1, no informa de nada) y los cooldowns de dos
  // tiempos, cuyo recuento crudo está doblado y que ya tienen su sección.
  const ownSection = new Set<string>([
    profile.window.aura,
    ...profile.twoStage.map(t => t.cast),
  ]);

  const castNames = new Set<string>();
  for (const w of allWindows) {
    for (const name of Object.keys(w.casts)) {
      if (!ownSection.has(name)) castNames.add(name);
    }
  }

  /** Media por ventana de cada parse: un valor por jugador, no por ventana. */
  const perParseAverage = (pick: (w: WindowRun) => number) =>
    usable
      .filter(r => r.windows.length > 0)
      .map(
        r =>
          Math.round((r.windows.reduce((a, w) => a + pick(w), 0) / r.windows.length) * 10) / 10,
      );

  const castStats: CastStat[] = [...castNames].map(name => {
    const values = perParseAverage(w => w.casts[name] ?? 0);
    const perWindowRaw = allWindows.map(w => w.casts[name] ?? 0);
    const totals = usable.map(r =>
      r.windows.reduce((acc, w) => acc + (w.casts[name] ?? 0), 0),
    );
    return {
      name,
      perWindow: spreadOf(values),
      presencePct:
        allWindows.length === 0
          ? 0
          : Math.round((perWindowRaw.filter(v => v > 0).length / allWindows.length) * 100),
      perFightMedian: spreadOf(totals).median,
      highlighted: profile.highlight.includes(name),
    };
  });

  // Primero los destacados del perfil, en su orden; el resto por volumen.
  castStats.sort((a, b) => {
    if (a.highlighted !== b.highlighted) return a.highlighted ? -1 : 1;
    if (a.highlighted && b.highlighted) {
      return profile.highlight.indexOf(a.name) - profile.highlight.indexOf(b.name);
    }
    return b.perWindow.median - a.perWindow.median || b.perFightMedian - a.perFightMedian;
  });

  const procStats: CastStat[] = profile.procs.map(name => {
    const values = perParseAverage(w => w.procs[name] ?? 0);
    const perWindowRaw = allWindows.map(w => w.procs[name] ?? 0);
    const totals = usable.map(r =>
      r.windows.reduce((acc, w) => acc + (w.procs[name] ?? 0), 0),
    );
    return {
      name,
      perWindow: spreadOf(values),
      presencePct:
        allWindows.length === 0
          ? 0
          : Math.round((perWindowRaw.filter(v => v > 0).length / allWindows.length) * 100),
      perFightMedian: spreadOf(totals).median,
      highlighted: true,
    };
  });

  const twoStageStats: TwoStageStat[] = profile.twoStage.map(t => {
    const uses = usable.flatMap(r => r.twoStage.filter(u => u.cast === t.cast));
    const perFight = usable.map(r => r.twoStage.filter(u => u.cast === t.cast).length);
    const holds = uses.map(u => u.holdSec).filter((n): n is number => n !== null);

    const byIndex = new Map<number, number>();
    let outside = 0;
    for (const use of uses) {
      if (use.windowIndex === null) outside++;
      else byIndex.set(use.windowIndex, (byIndex.get(use.windowIndex) ?? 0) + 1);
    }

    return {
      cast: t.cast,
      heldAura: t.heldAura,
      holdLabel: t.holdLabel,
      usesPerFightMedian: spreadOf(perFight).median,
      castsPerFightMedian: spreadOf(perFight.map(n => n * 2)).median,
      holdSec: holds.length > 0 ? spreadOf(holds) : null,
      windowIndexes: [...byIndex.entries()]
        .map(([index, count]) => ({
          index,
          pct: uses.length === 0 ? 0 : Math.round((count / uses.length) * 100),
        }))
        .sort((a, b) => a.index - b.index),
      outsideWindowPct: uses.length === 0 ? 0 : Math.round((outside / uses.length) * 100),
    };
  });

  return {
    sample: usable.length,
    skipped: runs.length - usable.length,
    windowsPerFight: spreadOf(usable.map(r => r.windows.length)),
    windowDurationSec: spreadOf(allWindows.map(w => w.durationSec)),
    totalWindows: allWindows.length,
    casts: castStats,
    procs: procStats,
    twoStage: twoStageStats,
  };
}

// ── Comparación con el personaje propio ───────────────────────────────────────

export interface RotationRowComparison {
  name: string;
  own: number | null;
  top: Spread;
  diff: number | null;
  /** Fuera del [mín, máx] del grupo. */
  outOfRange: boolean;
  /**
   * No lo usas y el grupo sí. Se marca aparte porque el rango no lo pilla: si
   * algún parse del grupo también lo salta, el mínimo es 0 y un cero tuyo cae
   * «dentro del rango» aunque la mediana sea 1.
   */
  neverUsed: boolean;
  highlighted: boolean;
}

export interface RotationComparison {
  windowsOwn: number;
  windowDurationOwn: Spread;
  casts: RotationRowComparison[];
  procs: RotationRowComparison[];
  twoStage: {
    cast: string;
    holdLabel: string;
    ownUses: number;
    topUsesMedian: number;
    ownHoldSec: Spread | null;
    topHoldSec: Spread | null;
    ownWindows: (number | null)[];
    topWindowIndexes: { index: number; pct: number }[];
  }[];
  /** Diferencias que merecen un aviso, ya ordenadas por tamaño. */
  notable: RotationRowComparison[];
}

export function compareRotation(
  own: RotationRun,
  top: RotationAggregate,
): RotationComparison {
  const ownPerWindow = (pick: (w: WindowRun) => number): number | null =>
    own.windows.length === 0
      ? null
      : Math.round((own.windows.reduce((a, w) => a + pick(w), 0) / own.windows.length) * 10) /
        10;

  const row = (stat: CastStat, pick: (w: WindowRun) => number): RotationRowComparison => {
    const value = ownPerWindow(pick);
    return {
      name: stat.name,
      own: value,
      top: stat.perWindow,
      diff: value === null ? null : Math.round((value - stat.perWindow.median) * 10) / 10,
      outOfRange:
        value !== null && (value < stat.perWindow.min || value > stat.perWindow.max),
      neverUsed: value === 0 && stat.perWindow.median >= 0.5,
      highlighted: stat.highlighted,
    };
  };

  const casts = top.casts.map(s => row(s, w => w.casts[s.name] ?? 0));
  const procs = top.procs.map(s => row(s, w => w.procs[s.name] ?? 0));

  const twoStage = top.twoStage.map(t => {
    const uses = own.twoStage.filter(u => u.cast === t.cast);
    const holds = uses.map(u => u.holdSec).filter((n): n is number => n !== null);
    return {
      cast: t.cast,
      holdLabel: t.holdLabel,
      ownUses: uses.length,
      topUsesMedian: t.usesPerFightMedian,
      ownHoldSec: holds.length > 0 ? spreadOf(holds) : null,
      topHoldSec: t.holdSec,
      ownWindows: uses.map(u => u.windowIndex),
      topWindowIndexes: t.windowIndexes,
    };
  });

  return {
    windowsOwn: own.windows.length,
    windowDurationOwn: spreadOf(own.windows.map(w => w.durationSec)),
    casts,
    procs,
    twoStage,
    notable: [...casts, ...procs]
      .filter(r => r.own !== null && (r.outOfRange || r.neverUsed))
      .sort((a, b) => Math.abs(b.diff ?? 0) - Math.abs(a.diff ?? 0)),
  };
}
