/**
 * «¿Qué del equipo del Top N me acercaría a su mediana en esta estadística?»
 *
 * Agnóstico de clase, spec y parche, como el resto del análisis: no sabe qué
 * stats da ningún objeto. WarcraftLogs no publica el desglose de un item —ni
 * `gameData.item` ni el gear del ranking traen stats—, así que la atribución
 * **se deduce del propio grupo**: si los que llevan tal abalorio tienen más
 * maestría que los que no, ese abalorio es sospechoso de dar maestría.
 *
 * Es correlación, no el presupuesto real de la pieza, y así se etiqueta en la
 * UI. Con n≈20 es lo único honesto que se puede sacar; a cambio no hay una sola
 * tabla que mantener cuando salga el siguiente parche.
 *
 * ── Por qué se trabaja en «puntos de reparto» y no en rating ───────────────
 *
 * El rating bruto lo domina el ilvl: un objeto popular entre los que mejor
 * equipados van sale asociado a «+200 de todo», que no dice nada. El reparto
 * (% que se lleva cada secundaria sobre el total de secundarias) es casi
 * independiente del ilvl, así que aísla la *elección* de la pieza. Al final se
 * traduce a rating con el total de secundarias del propio personaje, para dar
 * una cifra con la que comparar contra la tabla de valores.
 */
import type { CharacterBuild } from './characterBuild';
import { COSMETIC_SLOTS, slotName } from './characterBuild';
import {
  SECONDARY_KEYS,
  isSameBuild,
  quantile,
  secondaryShares,
  type SecondaryKey,
} from './statComparison';

/** Por debajo de esto un grupo no da para una mediana con la que comparar. */
const MIN_GROUP = 3;
/** Medio punto de reparto con n≈20 es ruido; no merece una sugerencia. */
const MIN_LIFT_PTS = 0.5;
/** Cuando no hay evidencia medible, se avisa igual si el grupo es casi unánime. */
const CONSENSUS_PCT = 60;
const MAX_SOURCES = 10;

/**
 * Slots intercambiables. Llevar un anillo en «Anillo 1» o en «Anillo 2» es
 * exactamente lo mismo, igual que los dos abalorios, así que un objeto que ya
 * llevas en el hueco gemelo no es una sugerencia: sería proponerte cambiarlo
 * de sitio.
 */
const PAIRED_SLOTS: Record<number, number> = { 10: 11, 11: 10, 12: 13, 13: 12 };

export type SourceKind = 'gear' | 'enchant' | 'gem';

/**
 * Cómo de sólida es la sugerencia:
 *  - `medida`: hay bastantes que lo llevan y bastantes que no, y la mediana de
 *    la stat difiere entre los dos grupos.
 *  - `consenso`: casi todo el grupo coincide, así que no hay con quién
 *    contrastar. No se puede estimar la ganancia, pero el dato sigue valiendo.
 */
export type Evidence = 'medida' | 'consenso';

export interface StatSource {
  /** Clave estable para el React key. */
  id: string;
  kind: SourceKind;
  evidence: Evidence;
  /** Slot afectado; las gemas son transversales y van con null. */
  slot: number | null;
  slotName: string | null;
  /** Lo que llevas ahora (id de objeto o de encantamiento), si llevas algo. */
  currentId: number | null;
  currentName: string | null;
  /** Lo que propone el grupo. */
  suggestedId: number;
  suggestedName: string | null;
  /** Gemas: cuántas llevas tú y cuántas lleva el grupo de mediana. */
  ownCount: number | null;
  topCount: number | null;
  /** Cuántos del grupo lo llevan, y en qué %. */
  users: number;
  usersPct: number;
  /** Ganancia estimada en puntos de reparto, o null si solo hay consenso. */
  liftPts: number | null;
  /** La misma ganancia en rating, con tu total de secundarias actual. */
  liftRating: number | null;
  /** Qué les pasa a las otras secundarias con el mismo cambio. */
  sideEffects: { key: SecondaryKey; label: string; liftPts: number }[];
  groupWith: number;
  groupWithout: number;
}

export interface StatAdvice {
  key: SecondaryKey;
  label: string;
  /** Builds del Top N que aportan reparto (sin contar la propia). */
  sample: number;
  /** Lo que te falta (+) o te sobra (−) hasta la mediana, en puntos de reparto. */
  gapPts: number;
  /** Lo mismo en rating, con tu total de secundarias. */
  gapRating: number;
  /** Ya estás en la mediana (±0.5 pts): no hay nada que buscar. */
  onTarget: boolean;
  sources: StatSource[];
  /**
   * Cuánto del hueco cubrirían las sugerencias medibles, sin repetir slot
   * (dos objetos del mismo slot son excluyentes), en puntos.
   */
  coveredPts: number;
  /** `coveredPts` sobre `gapPts`, 0–100 y recortado a 100. */
  coveragePct: number;
}

const LABELS: Record<SecondaryKey, string> = {
  crit: 'Crítico',
  haste: 'Celeridad',
  mastery: 'Maestría',
  versatility: 'Versatilidad',
};

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  return quantile([...values].sort((a, b) => a - b), 0.5);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Reparto de secundarias de cada build, descartando las que no lo tienen. */
type Shares = Record<SecondaryKey, number>;
interface Entry {
  build: CharacterBuild;
  shares: Shares;
}

/**
 * Diferencia de medianas entre quienes cumplen `has` y quienes no, para cada
 * secundaria. Devuelve null si cualquiera de los dos grupos es demasiado
 * pequeño para que la mediana signifique algo.
 */
function liftOf(
  entries: Entry[],
  has: (e: Entry) => boolean,
): { lifts: Record<SecondaryKey, number>; withCount: number; withoutCount: number } | null {
  const yes = entries.filter(has);
  const no = entries.filter(e => !has(e));
  if (yes.length < MIN_GROUP || no.length < MIN_GROUP) return null;

  const lifts = {} as Record<SecondaryKey, number>;
  for (const key of SECONDARY_KEYS) {
    lifts[key] =
      medianOf(yes.map(e => e.shares[key])) - medianOf(no.map(e => e.shares[key]));
  }
  return { lifts, withCount: yes.length, withoutCount: no.length };
}

function gemCount(build: CharacterBuild, gemId: number): number {
  return build.gear.reduce((acc, p) => acc + p.gems.filter(g => g.id === gemId).length, 0);
}

/**
 * Analiza una secundaria contra el Top N y devuelve qué piezas, encantamientos
 * y gemas del grupo podrían mover tu reparto hacia su mediana.
 *
 * Devuelve null si no hay referencia (nadie del grupo trae estadísticas) o si
 * el personaje propio no las trae.
 */
export function adviseForStat(
  own: CharacterBuild,
  top: CharacterBuild[],
  key: SecondaryKey,
): StatAdvice | null {
  const ownShares = secondaryShares(own.stats);
  if (!ownShares) return null;

  const entries: Entry[] = [];
  for (const build of top) {
    if (isSameBuild(build, own)) continue;
    const shares = secondaryShares(build.stats);
    if (shares) entries.push({ build, shares });
  }
  if (entries.length < MIN_GROUP * 2) return null;

  const label = LABELS[key];
  const topMedian = medianOf(entries.map(e => e.shares[key]));
  const gapPts = round1(topMedian - ownShares[key]);

  // El total de secundarias propio es lo que permite pasar de puntos de reparto
  // a rating: un cambio de equipo redistribuye el total, no lo aumenta.
  const ownSecTotal = SECONDARY_KEYS.reduce((a, k) => a + (own.stats?.[k] ?? 0), 0);
  const toRating = (pts: number) => Math.round((pts / 100) * ownSecTotal);

  const onTarget = Math.abs(gapPts) < MIN_LIFT_PTS;
  // Fuera del objetivo solo interesan los cambios que empujan hacia la mediana.
  const wanted = gapPts >= 0 ? 1 : -1;

  const sources: StatSource[] = [];

  const sideEffectsOf = (lifts: Record<SecondaryKey, number>) =>
    SECONDARY_KEYS.filter(k => k !== key && Math.abs(lifts[k]) >= MIN_LIFT_PTS)
      .map(k => ({ key: k, label: LABELS[k], liftPts: round1(lifts[k]) }))
      .sort((a, b) => Math.abs(b.liftPts) - Math.abs(a.liftPts));

  // ── Equipo y encantamientos, slot a slot ───────────────────────────────────
  for (let slot = 0; slot < 18; slot++) {
    if (COSMETIC_SLOTS.has(slot)) continue;
    const ownPiece = own.gear[slot];

    const pushCategorical = (
      kind: 'gear' | 'enchant',
      valueOf: (b: CharacterBuild) => number | null,
      nameOf: (b: CharacterBuild) => string | null,
      ownValue: number | null,
      /** Lo que ya llevas en otro hueco equivalente y por tanto no se propone. */
      alreadyOwned: Set<number> = new Set(),
    ) => {
      const present = entries.filter(e => valueOf(e.build) !== null);
      if (present.length < MIN_GROUP) return;

      const byValue = new Map<number, Entry[]>();
      for (const e of present) {
        const v = valueOf(e.build) as number;
        const list = byValue.get(v);
        if (list) list.push(e);
        else byValue.set(v, [e]);
      }

      for (const [value, group] of byValue) {
        if (value === ownValue || alreadyOwned.has(value)) continue;
        const usersPct = Math.round((group.length / entries.length) * 100);
        const measured = liftOf(entries, e => valueOf(e.build) === value);
        const name = nameOf(group[0].build);

        if (measured) {
          const lift = round1(measured.lifts[key]);
          if (Math.abs(lift) < MIN_LIFT_PTS || Math.sign(lift) !== wanted) continue;
          sources.push({
            id: `${kind}-${slot}-${value}`,
            kind,
            evidence: 'medida',
            slot,
            slotName: slotName(slot),
            currentId: ownValue,
            currentName: kind === 'gear' ? ownPiece?.name ?? null : null,
            suggestedId: value,
            suggestedName: name,
            ownCount: null,
            topCount: null,
            users: group.length,
            usersPct,
            liftPts: lift,
            liftRating: toRating(lift),
            sideEffects: sideEffectsOf(measured.lifts),
            groupWith: measured.withCount,
            groupWithout: measured.withoutCount,
          });
        } else if (usersPct >= CONSENSUS_PCT) {
          // Casi todos coinciden: no hay grupo de control con el que medir,
          // pero que tú seas la excepción sigue siendo información.
          sources.push({
            id: `${kind}-${slot}-${value}`,
            kind,
            evidence: 'consenso',
            slot,
            slotName: slotName(slot),
            currentId: ownValue,
            currentName: kind === 'gear' ? ownPiece?.name ?? null : null,
            suggestedId: value,
            suggestedName: name,
            ownCount: null,
            topCount: null,
            users: group.length,
            usersPct,
            liftPts: null,
            liftRating: null,
            sideEffects: [],
            groupWith: group.length,
            groupWithout: entries.length - group.length,
          });
        }
      }
    };

    pushCategorical(
      'gear',
      b => {
        const id = b.gear[slot]?.id ?? 0;
        return id > 0 ? id : null;
      },
      b => b.gear[slot]?.name ?? null,
      ownPiece && ownPiece.id > 0 ? ownPiece.id : null,
      (() => {
        const twin = PAIRED_SLOTS[slot];
        const twinId = twin === undefined ? 0 : own.gear[twin]?.id ?? 0;
        return twinId > 0 ? new Set([twinId]) : new Set<number>();
      })(),
    );

    pushCategorical(
      'enchant',
      b => (b.gear[slot]?.id ? b.gear[slot]?.permanentEnchant ?? null : null),
      () => null,
      ownPiece?.permanentEnchant ?? null,
    );
  }

  // ── Gemas ──────────────────────────────────────────────────────────────────
  //
  // Aquí la dosis es lo que importa: no es «la llevas o no», es cuántas. Se
  // compara la mediana de la stat entre quienes engarzan muchas y quienes
  // engarzan pocas, y se propone igualar el número del grupo.
  const gemIds = new Set<number>();
  for (const e of entries) for (const p of e.build.gear) for (const g of p.gems) gemIds.add(g.id);

  for (const gemId of gemIds) {
    const counts = entries.map(e => gemCount(e.build, gemId));
    const topCount = Math.round(medianOf(counts));
    const ownCount = gemCount(own, gemId);
    // Solo se sugiere en la dirección del hueco: si falta reparto, subir una
    // gema que el grupo lleva más que tú; si sobra, bajar una que llevas de más.
    const delta = topCount - ownCount;
    if (delta === 0 || Math.sign(delta) !== wanted) continue;

    const threshold = Math.max(1, topCount);
    const measured = liftOf(entries, e => gemCount(e.build, gemId) >= threshold);
    const users = counts.filter(c => c > 0).length;
    const usersPct = Math.round((users / entries.length) * 100);
    const name = null;

    if (measured) {
      const lift = round1(measured.lifts[key]);
      if (Math.abs(lift) < MIN_LIFT_PTS || Math.sign(lift) !== wanted) continue;
      sources.push({
        id: `gem-${gemId}`,
        kind: 'gem',
        evidence: 'medida',
        slot: null,
        slotName: null,
        currentId: null,
        currentName: null,
        suggestedId: gemId,
        suggestedName: name,
        ownCount,
        topCount,
        users,
        usersPct,
        liftPts: lift,
        liftRating: toRating(lift),
        sideEffects: sideEffectsOf(measured.lifts),
        groupWith: measured.withCount,
        groupWithout: measured.withoutCount,
      });
    } else if (usersPct >= CONSENSUS_PCT) {
      sources.push({
        id: `gem-${gemId}`,
        kind: 'gem',
        evidence: 'consenso',
        slot: null,
        slotName: null,
        currentId: null,
        currentName: null,
        suggestedId: gemId,
        suggestedName: name,
        ownCount,
        topCount,
        users,
        usersPct,
        liftPts: null,
        liftRating: null,
        sideEffects: [],
        groupWith: users,
        groupWithout: entries.length - users,
      });
    }
  }

  // Medidas primero y por tamaño del efecto; los consensos, por cuánta gente.
  sources.sort((a, b) => {
    if ((a.liftPts === null) !== (b.liftPts === null)) return a.liftPts === null ? 1 : -1;
    if (a.liftPts !== null && b.liftPts !== null) {
      return Math.abs(b.liftPts) - Math.abs(a.liftPts);
    }
    return b.usersPct - a.usersPct;
  });

  const trimmed = sources.slice(0, MAX_SOURCES);

  // Para la cobertura solo cuenta una sugerencia por slot: dos objetos del
  // mismo slot no se pueden llevar a la vez, así que sumarlos engañaría.
  const bestPerLever = new Map<string, number>();
  for (const s of trimmed) {
    if (s.liftPts === null) continue;
    const lever = s.kind === 'gem' ? `gem-${s.suggestedId}` : `${s.kind}-${s.slot}`;
    const prev = bestPerLever.get(lever);
    if (prev === undefined || Math.abs(s.liftPts) > Math.abs(prev)) {
      bestPerLever.set(lever, s.liftPts);
    }
  }
  const coveredPts = round1([...bestPerLever.values()].reduce((a, b) => a + b, 0));
  const coveragePct =
    gapPts === 0 ? 0 : Math.min(100, Math.max(0, Math.round((coveredPts / gapPts) * 100)));

  return {
    key,
    label,
    sample: entries.length,
    gapPts,
    gapRating: toRating(gapPts),
    onTarget,
    sources: trimmed,
    coveredPts,
    coveragePct,
  };
}
