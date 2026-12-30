/**
 * Compara las estadísticas de un personaje contra las del Top N.
 *
 * Agnóstico de clase y spec, como el resto del análisis: no sabe qué
 * estadística «debería» priorizar nadie. Toda la referencia sale del propio
 * grupo que se le pasa, así que vale igual para un DK que para un healer y no
 * hay que tocarlo cuando cambien los BiS de un parche.
 *
 * Dos lecturas, porque una sola engaña:
 *
 *  1. **Valor absoluto** (rating). Responde «¿tengo tanto crítico como ellos?»,
 *     pero depende muchísimo del ilvl: con 15 ilvls menos sales por debajo en
 *     todo y eso no dice nada del reparto. Por eso el resultado incluye la
 *     comparación de ilvl, para poder leer el resto en contexto.
 *  2. **Reparto** (% que representa cada secundaria sobre el total de
 *     secundarias). Esto es casi independiente del ilvl y es lo que responde
 *     «¿estoy priorizando lo mismo que ellos?».
 */
import type { CharacterBuild, CharacterStats } from './characterBuild';

/** Las cuatro secundarias, que son las que se reparten con enchants y gemas. */
export const SECONDARY_KEYS = ['crit', 'haste', 'mastery', 'versatility'] as const;
export type SecondaryKey = (typeof SECONDARY_KEYS)[number];

type ComparableKey = SecondaryKey | 'primary';

/**
 * Lo que se compara: la stat principal y las cuatro secundarias.
 *
 * Fuera quedan aguante, armadura y las terciarias (velocidad, robo de vida,
 * evitación): no se eligen —salen de lo que toque el equipo— y como suelen
 * valer 0 en buena parte del grupo, cualquier diferencia se convertía en
 * porcentajes enormes que no significaban nada. El Top N las sigue mostrando
 * en su propia tabla; aquí solo estorbaban.
 */
const COMPARABLE: { key: ComparableKey; label: string; secondary: boolean }[] = [
  { key: 'primary', label: 'Stat principal', secondary: false },
  { key: 'crit', label: 'Crítico', secondary: true },
  { key: 'haste', label: 'Celeridad', secondary: true },
  { key: 'mastery', label: 'Maestría', secondary: true },
  { key: 'versatility', label: 'Versatilidad', secondary: true },
];

function statValue(stats: CharacterStats | null, key: ComparableKey): number | null {
  if (!stats) return null;
  if (key === 'primary') return stats.primary?.value ?? null;
  return stats[key] ?? null;
}

/**
 * Mismo parse: mismo informe, mismo pull y mismo nombre. Sirve para sacar al
 * propio personaje de la referencia cuando ya está dentro del Top N.
 */
export function isSameBuild(a: CharacterBuild, b: CharacterBuild): boolean {
  return a.reportCode === b.reportCode && a.fightID === b.fightID && a.name === b.name;
}

/** Percentil de tipo «nearest rank» sobre valores ya ordenados. */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface TopRange {
  min: number;
  p25: number;
  median: number;
  p75: number;
  max: number;
  avg: number;
  /** Cuántos del Top N aportaron dato a esta estadística. */
  sample: number;
}

export type Position = 'below' | 'within' | 'above';

export interface StatComparison {
  key: ComparableKey;
  label: string;
  secondary: boolean;
  own: number | null;
  top: TopRange;
  /** Diferencia absoluta contra la mediana del grupo. */
  diff: number | null;
  /** La misma diferencia en % de la mediana. */
  diffPct: number | null;
  /** % del Top N que queda por debajo del personaje (0–100). */
  percentile: number | null;
  position: Position;
  /**
   * Desviación robusta: (valor − mediana) / (IQR/2). Dentro del rango
   * intercuartílico sale entre −1 y 1. Se usa IQR y no desviación típica
   * porque con 20 parses un solo outlier mueve demasiado la media.
   */
  deviation: number | null;
  /** Se sale de lo normal del grupo: fuera de [min, max] o |deviation| ≥ 2. */
  outstanding: boolean;
}

export interface ShareComparison {
  key: SecondaryKey;
  label: string;
  /** % que representa esa secundaria sobre el total de secundarias. */
  ownPct: number | null;
  topMedianPct: number;
  /** Diferencia en puntos porcentuales. */
  diffPts: number | null;
}

export interface ItemLevelComparison {
  own: number | null;
  top: TopRange;
  diff: number | null;
  position: Position;
}

export interface StatComparisonResult {
  /** Parses del Top N que aportaron estadísticas (sin contar el propio). */
  sample: number;
  /** El parse propio estaba en el Top N y se excluyó de la referencia. */
  selfExcluded: boolean;
  itemLevel: ItemLevelComparison | null;
  stats: StatComparison[];
  shares: ShareComparison[];
  /** Estadísticas fuera del rango del grupo, de mayor a menor desviación. */
  outOfRange: StatComparison[];
  /** Secundarias cuyo reparto se desvía ≥ 5 puntos del grupo. */
  skewedShares: ShareComparison[];
}

function buildRange(values: number[]): TopRange {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: sorted[0],
    p25: Math.round(quantile(sorted, 0.25)),
    median: Math.round(quantile(sorted, 0.5)),
    p75: Math.round(quantile(sorted, 0.75)),
    max: sorted[sorted.length - 1],
    avg: Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length),
    sample: sorted.length,
  };
}

function compareOne(
  key: ComparableKey,
  label: string,
  secondary: boolean,
  own: number | null,
  values: number[],
): StatComparison {
  const top = buildRange(values);
  const sorted = [...values].sort((a, b) => a - b);

  if (own === null) {
    return {
      key, label, secondary, own: null, top,
      diff: null, diffPct: null, percentile: null,
      position: 'within', deviation: null, outstanding: false,
    };
  }

  const diff = own - top.median;
  const diffPct = top.median !== 0 ? Math.round((diff / top.median) * 1000) / 10 : null;
  const below = sorted.filter(v => v < own).length;
  const percentile = Math.round((below / sorted.length) * 100);

  const iqr = top.p75 - top.p25;
  // Si los 20 están pegados (IQR 0) la desviación relativa no significa nada;
  // se deja en null y la posición frente a [min, max] hace el trabajo.
  const deviation = iqr > 0 ? Math.round((diff / (iqr / 2)) * 10) / 10 : null;

  const position: Position = own < top.min ? 'below' : own > top.max ? 'above' : 'within';
  const outstanding = position !== 'within' || (deviation !== null && Math.abs(deviation) >= 2);

  return { key, label, secondary, own, top, diff, diffPct, percentile, position, deviation, outstanding };
}

/** Reparto de secundarias de una build, en % sobre el total. */
export function secondaryShares(stats: CharacterStats | null): Record<SecondaryKey, number> | null {
  if (!stats) return null;
  const values = SECONDARY_KEYS.map(k => stats[k] ?? 0);
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const out = {} as Record<SecondaryKey, number>;
  SECONDARY_KEYS.forEach((k, i) => {
    out[k] = (values[i] / total) * 100;
  });
  return out;
}

/**
 * Compara `own` contra `top`. Devuelve null si el grupo no trae estadísticas
 * (sin referencia no hay comparación que hacer).
 */
export function compareAgainstTop(
  own: CharacterBuild,
  top: CharacterBuild[],
): StatComparisonResult | null {
  // Si el parse propio está en el Top N hay que sacarlo de la referencia: si no,
  // el personaje entra en su propia mediana y además nunca podría quedar «por
  // encima del máximo», porque el máximo sería él mismo.
  const isSelf = (b: CharacterBuild) => isSameBuild(b, own);
  const selfExcluded = top.some(isSelf);

  const withStats = top.filter(b => b.stats !== null && !isSelf(b));
  if (withStats.length === 0) return null;

  const stats = COMPARABLE.map(({ key, label, secondary }) => {
    const values = withStats
      .map(b => statValue(b.stats, key))
      .filter((v): v is number => typeof v === 'number');
    return values.length > 0
      ? compareOne(key, label, secondary, statValue(own.stats, key), values)
      : null;
  }).filter((c): c is StatComparison => c !== null);

  // Reparto: se saca el de cada build y se toma la mediana de los repartos, no
  // el reparto de las medianas (que no tiene por qué sumar 100).
  const ownShares = secondaryShares(own.stats);
  const topShares = withStats
    .map(b => secondaryShares(b.stats))
    .filter((s): s is Record<SecondaryKey, number> => s !== null);

  const shares: ShareComparison[] = SECONDARY_KEYS.map(key => {
    const label = COMPARABLE.find(c => c.key === key)?.label ?? key;
    const sorted = topShares.map(s => s[key]).sort((a, b) => a - b);
    const topMedianPct = sorted.length > 0 ? Math.round(quantile(sorted, 0.5) * 10) / 10 : 0;
    const ownPct = ownShares ? Math.round(ownShares[key] * 10) / 10 : null;
    return {
      key,
      label,
      ownPct,
      topMedianPct,
      diffPts: ownPct !== null ? Math.round((ownPct - topMedianPct) * 10) / 10 : null,
    };
  });

  const ilvls = withStats
    .map(b => b.itemLevel)
    .filter((n): n is number => typeof n === 'number');
  let itemLevel: ItemLevelComparison | null = null;
  if (ilvls.length > 0) {
    const range = buildRange(ilvls);
    const ownIlvl = own.itemLevel;
    itemLevel = {
      own: ownIlvl,
      top: range,
      diff: ownIlvl !== null ? ownIlvl - range.median : null,
      position:
        ownIlvl === null || (ownIlvl >= range.min && ownIlvl <= range.max)
          ? 'within'
          : ownIlvl < range.min
            ? 'below'
            : 'above',
    };
  }

  return {
    sample: withStats.length,
    selfExcluded,
    itemLevel,
    stats,
    shares,
    outOfRange: stats
      .filter(s => s.outstanding && s.own !== null)
      .sort((a, b) => Math.abs(b.deviation ?? 0) - Math.abs(a.deviation ?? 0)),
    // 5 puntos sobre ~25% de reparto medio es ya un sesgo claro de prioridad.
    skewedShares: shares.filter(s => s.diffPts !== null && Math.abs(s.diffPts) >= 5),
  };
}
