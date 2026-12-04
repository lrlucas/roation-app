/**
 * Modelo de «build de personaje» y su agregación, **agnóstico de clase y spec**.
 *
 * Todo lo que hay aquí se alimenta de dos fuentes crudas de WarcraftLogs y no
 * contiene un solo id de hechizo, talento ni objeto concreto, así que sirve
 * igual para un DK Escarcha que para un Mago Arcano o cualquier spec futura:
 *
 *  - `characterRankings(includeCombatantInfo: true)` → el `gear` con **nombres**
 *    de objeto, encantamientos, gemas y bonusIDs, para los 20 de una tacada.
 *  - el evento `CombatantInfo` del pull → las **estadísticas** (crítico, celeridad,
 *    maestría, versatilidad…) y el `setID` de cada pieza, que el ranking no trae.
 *
 * Las dos traen el gear en el mismo orden de slots pero con formas distintas
 * (ilvl string vs number, `name` solo en una, `setID` solo en la otra), de ahí
 * que la normalización y el merge vivan en un único sitio.
 *
 * Criterio de diseño: **nada de listas blancas por expansión**. Qué slots se
 * encantan o se engarzan cambia cada parche, así que se deduce de los propios
 * datos del Top 20 (ver `summarizeBuilds`) en lugar de hardcodearse.
 */

// ── Slots ─────────────────────────────────────────────────────────────────────

/**
 * Orden de slots de WoW tal y como lo devuelve WCL (18 posiciones, fijo).
 * Camisa (3) y tabardo (17) vienen siempre con id 0 / ilvl 0 cuando están
 * vacíos y no cuentan para el ilvl medio.
 */
export const GEAR_SLOTS = [
  'Cabeza', 'Cuello', 'Hombros', 'Camisa', 'Pecho', 'Cintura', 'Piernas',
  'Pies', 'Muñecas', 'Manos', 'Anillo 1', 'Anillo 2', 'Abalorio 1',
  'Abalorio 2', 'Capa', 'Arma principal', 'Arma secundaria', 'Tabardo',
] as const;

/** Slots puramente cosméticos: nunca llevan stats, enchant ni gema. */
export const COSMETIC_SLOTS = new Set([3, 17]);

export function slotName(slot: number): string {
  return GEAR_SLOTS[slot] ?? `Slot ${slot}`;
}

// ── Tipos de dominio ──────────────────────────────────────────────────────────

export interface Gem {
  id: number;
  itemLevel: number | null;
}

export interface GearPiece {
  /** Índice de slot (0–17), que es también su posición en el array de WCL. */
  slot: number;
  slotName: string;
  /** id 0 = slot vacío. */
  id: number;
  name: string | null;
  icon: string | null;
  quality: string | null;
  itemLevel: number | null;
  /** id del encantamiento permanente, o null si la pieza no lleva. */
  permanentEnchant: number | null;
  /** Encantamiento temporal (piedra de afilar, aceite, runa…). */
  temporaryEnchant: number | null;
  bonusIDs: number[];
  gems: Gem[];
  /** id del conjunto de tier, si la pieza pertenece a uno. */
  setID: number | null;
}

/**
 * Estadísticas del personaje al empezar el pull, en *rating* bruto (no en %).
 * WCL reporta crítico y celeridad por separado para cuerpo a cuerpo, distancia
 * y hechizos, pero en la práctica el rating es el mismo en las tres; se colapsa
 * a un único valor y se conservan las tres versiones de versatilidad porque sí
 * difieren (daño hecho vs daño reducido).
 */
export interface CharacterStats {
  /** Stat principal, deducida de cuál de las tres es mayor. */
  primary: { kind: 'strength' | 'agility' | 'intellect'; value: number } | null;
  stamina: number | null;
  armor: number | null;
  crit: number | null;
  haste: number | null;
  mastery: number | null;
  versatility: number | null;
  speed: number | null;
  leech: number | null;
  avoidance: number | null;
}

/** Un jugador del Top N con su equipo y sus estadísticas. */
export interface CharacterBuild {
  rank: number;
  name: string;
  server: string;
  region: string;
  guild: string | null;
  /** Métrica del ranking (DPS o HPS según el rol de la spec). */
  amount: number;
  durationSec: number;
  reportCode: string;
  fightID: number;
  /** Spec id de WoW leído del CombatantInfo; sirve para detectar un log mal clasificado. */
  specID: number | null;
  itemLevel: number | null;
  gear: GearPiece[];
  stats: CharacterStats | null;
}

// ── Normalización ─────────────────────────────────────────────────────────────

/** WCL mezcla números y strings numéricos según el endpoint. */
function num(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function numOrZero(value: unknown): number {
  return num(value) ?? 0;
}

function normalizeGems(raw: unknown): Gem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(g => ({ id: numOrZero((g as any)?.id), itemLevel: num((g as any)?.itemLevel) }))
    .filter(g => g.id > 0);
}

/**
 * Convierte una pieza cruda (de cualquiera de las dos fuentes) al modelo.
 * `slot` es la posición en el array, que es la que identifica el slot: WCL no
 * manda un campo de slot explícito.
 */
export function normalizeGearPiece(raw: unknown, slot: number): GearPiece {
  const g = (raw ?? {}) as Record<string, unknown>;
  const ilvl = num(g.itemLevel);
  return {
    slot,
    slotName: slotName(slot),
    id: numOrZero(g.id),
    name: typeof g.name === 'string' && g.name !== '' ? g.name : null,
    icon: typeof g.icon === 'string' && g.icon !== '' ? g.icon : null,
    quality: typeof g.quality === 'string' && g.quality !== '' ? g.quality : null,
    // Un slot vacío llega como ilvl 0/1; no es un ilvl real.
    itemLevel: ilvl !== null && ilvl > 1 ? ilvl : null,
    permanentEnchant: num(g.permanentEnchant),
    temporaryEnchant: num(g.temporaryEnchant),
    bonusIDs: Array.isArray(g.bonusIDs) ? g.bonusIDs.map(numOrZero).filter(n => n > 0) : [],
    gems: normalizeGems(g.gems),
    setID: num(g.setID),
  };
}

export function normalizeGear(raw: unknown): GearPiece[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((piece, i) => normalizeGearPiece(piece, i));
}

/**
 * Funde el gear del ranking (que trae los nombres) con el del CombatantInfo
 * (que trae el `setID`). El ranking manda, porque es la fuente que el usuario
 * ve en WarcraftLogs; del CombatantInfo solo se rellenan huecos.
 */
export function mergeGearSources(
  rankingGear: GearPiece[],
  combatantGear: GearPiece[],
): GearPiece[] {
  if (combatantGear.length === 0) return rankingGear;
  if (rankingGear.length === 0) return combatantGear;

  return rankingGear.map((piece, i) => {
    const alt = combatantGear[i];
    if (!alt || alt.id !== piece.id) return piece;
    return {
      ...piece,
      setID: piece.setID ?? alt.setID,
      icon: piece.icon ?? alt.icon,
      quality: piece.quality ?? alt.quality,
      itemLevel: piece.itemLevel ?? alt.itemLevel,
      permanentEnchant: piece.permanentEnchant ?? alt.permanentEnchant,
      temporaryEnchant: piece.temporaryEnchant ?? alt.temporaryEnchant,
      gems: piece.gems.length > 0 ? piece.gems : alt.gems,
    };
  });
}

/**
 * Lee las estadísticas del evento CombatantInfo. Devuelve null si el evento no
 * trae ninguna (pasa en logs antiguos o mal parseados), para poder distinguir
 * «no hay dato» de «el dato es 0».
 */
export function extractStats(raw: unknown): CharacterStats | null {
  const e = (raw ?? {}) as Record<string, unknown>;

  const candidates: { kind: 'strength' | 'agility' | 'intellect'; value: number }[] = [
    { kind: 'strength', value: numOrZero(e.strength) },
    { kind: 'agility', value: numOrZero(e.agility) },
    { kind: 'intellect', value: numOrZero(e.intellect) },
  ];
  const best = candidates.reduce((a, b) => (b.value > a.value ? b : a));

  const stats: CharacterStats = {
    primary: best.value > 0 ? best : null,
    stamina: num(e.stamina),
    armor: num(e.armor),
    // Las tres variantes (melee/ranged/spell) traen el mismo rating; se toma
    // la primera que exista para no depender del tipo de spec.
    crit: num(e.critMelee) ?? num(e.critSpell) ?? num(e.critRanged),
    haste: num(e.hasteMelee) ?? num(e.hasteSpell) ?? num(e.hasteRanged),
    mastery: num(e.mastery),
    versatility: num(e.versatilityDamageDone) ?? num(e.versatilityHealingDone),
    speed: num(e.speed),
    leech: num(e.leech),
    avoidance: num(e.avoidance),
  };

  const hasAny = Object.values(stats).some(v => v !== null);
  return hasAny ? stats : null;
}

/** ilvl medio de las piezas reales (excluye camisa, tabardo y slots vacíos). */
export function averageItemLevel(gear: GearPiece[]): number | null {
  const levels = gear
    .filter(p => !COSMETIC_SLOTS.has(p.slot) && p.itemLevel !== null)
    .map(p => p.itemLevel as number);
  if (levels.length === 0) return null;
  return Math.round(levels.reduce((a, b) => a + b, 0) / levels.length);
}

// ── Agregación ────────────────────────────────────────────────────────────────

export interface Distribution {
  /** id del encantamiento / gema / objeto. */
  id: number;
  /** Nombre, cuando la fuente lo trae (las gemas y enchants solo dan id). */
  name: string | null;
  count: number;
  /** % sobre el total de builds con dato en ese slot. */
  pct: number;
}

export interface SlotSummary {
  slot: number;
  slotName: string;
  /**
   * `true` si el slot se encanta en este parche. Se deduce de los datos: si
   * ningún jugador del Top N lo lleva encantado, es que no es encantable —
   * así no hay que mantener listas por expansión.
   */
  enchantable: boolean;
  /** Reparto de encantamientos entre quienes sí llevan. */
  enchants: Distribution[];
  /** Cuántos dejaron el slot sin encantar pese a ser encantable. */
  missingEnchant: number;
  /** Reparto de objetos equipados en el slot. */
  items: Distribution[];
  /** Nº medio de gemas en el slot (0 si no se engarza). */
  avgGems: number;
  /** ilvl medio del slot. */
  avgItemLevel: number | null;
}

export interface StatSummary {
  key: keyof Omit<CharacterStats, 'primary'> | 'primary';
  label: string;
  min: number;
  max: number;
  avg: number;
  median: number;
  /** Cuántas builds aportaron dato. */
  sample: number;
}

export interface BuildsSummary {
  sample: number;
  itemLevel: { min: number; max: number; avg: number } | null;
  stats: StatSummary[];
  slots: SlotSummary[];
  /** Gemas más usadas, sumando todos los slots. */
  gems: Distribution[];
  /**
   * Nº de piezas que pertenecen a algún conjunto, por jugador. OJO: el `setID`
   * de WCL marca cualquier item set, no solo el tier de banda, así que la media
   * puede pasar de 5 (el máximo de piezas de tier). No se llama «tier» porque
   * no lo es: en Midnight 12.1 marca también armas y abalorios.
   */
  setPieces: { avg: number; distribution: Record<number, number> } | null;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function distribute(
  entries: { id: number; name: string | null }[],
): Distribution[] {
  const total = entries.length;
  const byId = new Map<number, { name: string | null; count: number }>();
  for (const { id, name } of entries) {
    const prev = byId.get(id);
    if (prev) {
      prev.count++;
      if (!prev.name && name) prev.name = name;
    } else {
      byId.set(id, { name, count: 1 });
    }
  }
  return [...byId.entries()]
    .map(([id, { name, count }]) => ({
      id,
      name,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);
}

const STAT_LABELS: { key: StatSummary['key']; label: string }[] = [
  { key: 'primary', label: 'Stat principal' },
  { key: 'crit', label: 'Crítico' },
  { key: 'haste', label: 'Celeridad' },
  { key: 'mastery', label: 'Maestría' },
  { key: 'versatility', label: 'Versatilidad' },
  { key: 'stamina', label: 'Aguante' },
  { key: 'armor', label: 'Armadura' },
  { key: 'speed', label: 'Velocidad' },
  { key: 'leech', label: 'Robo de vida' },
  { key: 'avoidance', label: 'Evitación' },
];

/**
 * Resume un Top N: rangos de estadísticas, qué se encanta y con qué, qué gemas
 * se usan y cuánto tier se lleva. Todo se calcula sobre los datos recibidos, sin
 * saber de qué clase son.
 */
export function summarizeBuilds(builds: CharacterBuild[]): BuildsSummary {
  const sample = builds.length;

  const ilvls = builds.map(b => b.itemLevel).filter((n): n is number => n !== null);
  const itemLevel = ilvls.length
    ? {
        min: Math.min(...ilvls),
        max: Math.max(...ilvls),
        avg: Math.round(ilvls.reduce((a, b) => a + b, 0) / ilvls.length),
      }
    : null;

  const stats: StatSummary[] = [];
  for (const { key, label } of STAT_LABELS) {
    const values = builds
      .map(b => (key === 'primary' ? b.stats?.primary?.value ?? null : b.stats?.[key] ?? null))
      .filter((n): n is number => typeof n === 'number');
    if (values.length === 0) continue;
    stats.push({
      key,
      label,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
      median: median(values),
      sample: values.length,
    });
  }

  const slots: SlotSummary[] = [];
  for (let slot = 0; slot < GEAR_SLOTS.length; slot++) {
    if (COSMETIC_SLOTS.has(slot)) continue;
    const pieces = builds
      .map(b => b.gear[slot])
      .filter((p): p is GearPiece => !!p && p.id > 0);
    if (pieces.length === 0) continue;

    const withEnchant = pieces.filter(p => p.permanentEnchant !== null);
    const slotIlvls = pieces.map(p => p.itemLevel).filter((n): n is number => n !== null);

    slots.push({
      slot,
      slotName: slotName(slot),
      enchantable: withEnchant.length > 0,
      enchants: distribute(
        withEnchant.map(p => ({ id: p.permanentEnchant as number, name: null })),
      ),
      missingEnchant: withEnchant.length > 0 ? pieces.length - withEnchant.length : 0,
      items: distribute(pieces.map(p => ({ id: p.id, name: p.name }))),
      avgGems:
        Math.round((pieces.reduce((a, p) => a + p.gems.length, 0) / pieces.length) * 100) / 100,
      avgItemLevel: slotIlvls.length
        ? Math.round(slotIlvls.reduce((a, b) => a + b, 0) / slotIlvls.length)
        : null,
    });
  }

  const gems = distribute(
    builds.flatMap(b => b.gear.flatMap(p => p.gems.map(g => ({ id: g.id, name: null })))),
  );

  const setCounts = builds.map(
    b => new Set(b.gear.filter(p => p.setID !== null && p.setID > 0).map(p => p.slot)).size,
  );
  const setPieces = setCounts.some(n => n > 0)
    ? {
        avg: Math.round((setCounts.reduce((a, b) => a + b, 0) / setCounts.length) * 10) / 10,
        distribution: setCounts.reduce<Record<number, number>>((acc, n) => {
          acc[n] = (acc[n] ?? 0) + 1;
          return acc;
        }, {}),
      }
    : null;

  return { sample, itemLevel, stats, slots, gems, setPieces };
}

// ── Nombres de objeto ─────────────────────────────────────────────────────────

/**
 * Índice id de objeto → nombre, construido a partir de builds que sí traen
 * nombre (las del ranking).
 *
 * Hace falta porque las dos fuentes de WCL no son simétricas: el ranking trae
 * `name` en cada pieza, pero el evento `CombatantInfo` —la única fuente cuando
 * el análisis arranca de un log propio— solo trae el id. `playerDetails`
 * tampoco ayuda: su `combatantInfo` viene vacío.
 */
export function buildItemNameIndex(builds: CharacterBuild[]): Record<number, string> {
  const index: Record<number, string> = {};
  for (const build of builds) {
    for (const piece of build.gear) {
      // Las gemas no traen nombre en ninguna de las dos fuentes, así que solo
      // se indexan las piezas de equipo.
      if (piece.id > 0 && piece.name && !index[piece.id]) index[piece.id] = piece.name;
    }
  }
  return index;
}

/**
 * Rellena los nombres que falten usando el índice. Las piezas que nadie del
 * Top 20 lleva se quedan sin nombre (el UI cae al id, que sigue enlazando a
 * Wowhead); es una limitación conocida, no un error.
 */
export function applyItemNames(
  gear: GearPiece[],
  names: Record<number, string>,
): GearPiece[] {
  return gear.map(piece =>
    piece.name || !names[piece.id] ? piece : { ...piece, name: names[piece.id] },
  );
}
