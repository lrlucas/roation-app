/**
 * Análisis de personaje: qué llevan equipado los mejores jugadores de **una
 * clase/spec cualquiera** en un jefe concreto.
 *
 * Es el orquestador: decide qué pedirle a WarcraftLogs y en qué orden, y deja
 * el modelado de los datos a `characterBuild` (agnóstico de clase) y el guardado
 * a `firestoreCache` (agnóstico de contenido). Aquí no hay ni un id de hechizo,
 * objeto o talento: todo sale de la clase y spec que elija el usuario.
 *
 * Coste: **1 consulta** para el ranking (que ya trae el equipo de los 20) y
 * **1 por pull distinto** para las estadísticas, que no vienen en el ranking.
 * Como los 20 mejores suelen estar en 20 pulls distintos, son ~21 consultas la
 * primera vez; después sale de caché.
 */
import { getRankings, fetchFightCombatantInfo, isWorldRegion } from '../api/warcraftlogs';
import type { FilterState, RankingEntry } from '../types/warcraftlogs';
import { WOW_CLASSES } from '../data/wowData';
import { withRetry, mapInBatches } from './async';
import {
  normalizeGear,
  applyItemNames,
  mergeGearSources,
  extractStats,
  averageItemLevel,
  summarizeBuilds,
} from './characterBuild';
import type { CharacterBuild, BuildsSummary } from './characterBuild';

/** Cuántos parses se analizan. */
export const TOP_N = 20;

/** Pulls en paralelo. Más alto empieza a provocar 429/502 en WCL. */
const BATCH_SIZE = 5;

export interface CharacterAnalysisMeta {
  className: string;
  specName: string;
  encounterId: number;
  encounterName: string;
  difficulty: number;
  difficultyName: string;
  patch: string;
  region: string;
  /** Métrica por la que se pidió el ranking: 'dps' o 'hps'. */
  metric: 'dps' | 'hps';
  /** Parses que se pidieron frente a los que de verdad se pudieron analizar. */
  requested: number;
  analyzed: number;
  /** Jugadores cuyo CombatantInfo no se pudo resolver (quedan sin stats). */
  withoutStats: number;
}

export interface CharacterAnalysisResult {
  meta: CharacterAnalysisMeta;
  builds: CharacterBuild[];
  summary: BuildsSummary;
}

export interface AnalyzeParams {
  filters: FilterState;
  encounterName: string;
  difficultyName: string;
  /** Progreso de la fase lenta (un paso por pull). */
  onProgress?: (done: number, total: number) => void;
}

/**
 * Métrica de ranking de la spec. Un healer rankeado por `dps` devolvería a los
 * que más daño hacen, que no son los mejores healers; los tanques se siguen
 * rankeando por daño, que es lo que usa WCL por defecto.
 */
export function rankingMetricFor(className: string, specName: string): 'dps' | 'hps' {
  const spec = WOW_CLASSES.find(c => c.slug === className)?.specs.find(s => s.slug === specName);
  return spec?.role === 'healer' ? 'hps' : 'dps';
}

/** Clave de un pull: varios del Top 20 pueden venir del mismo reporte. */
function fightKey(entry: RankingEntry): string {
  return `${entry.report.code}#${entry.report.fightID}`;
}

/**
 * Resuelve el `sourceID` del jugador dentro del pull. Se cruza por nombre y, si
 * el reino está disponible en las dos partes, también por reino: en un mismo
 * raid puede haber dos personajes con el mismo nombre de reinos distintos.
 */
function resolveSourceId(
  actors: { id: number; name: string; server: string | null }[],
  name: string,
  server: string,
): number | null {
  const sameName = actors.filter(a => a.name === name);
  if (sameName.length === 0) return null;
  if (sameName.length === 1) return sameName[0].id;
  const exact = sameName.find(a => a.server && server && a.server === server);
  return (exact ?? sameName[0]).id;
}

/**
 * Ejecuta el análisis completo. Lanza si el ranking falla (sin ranking no hay
 * nada que enseñar); un pull suelto que falle solo deja a ese jugador sin
 * estadísticas, con su equipo intacto.
 */
export async function analyzeTopCharacters(
  params: AnalyzeParams,
): Promise<CharacterAnalysisResult> {
  const { filters, encounterName, difficultyName, onProgress } = params;

  if (filters.encounterId === null || filters.difficulty === null) {
    throw new Error('Hay que elegir jefe y dificultad.');
  }

  const metric = rankingMetricFor(filters.className, filters.specName);

  // 1. El ranking ya trae el equipo completo de los 20 (con gemas, encantamientos
  //    y bonusIDs), así que el equipo cuesta una sola consulta.
  const rankings = await withRetry(() =>
    getRankings({
      encounterId: filters.encounterId as number,
      difficulty: filters.difficulty as number,
      className: filters.className,
      specName: filters.specName,
      region: isWorldRegion(filters.region) ? undefined : filters.region,
      serverSlug: filters.realm
        ? filters.realm.toLowerCase().replace(/['\s]/g, '-')
        : undefined,
      partition: filters.partitionId,
      metric,
      includeCombatantInfo: true,
    }),
  );

  const entries = (rankings.rankings ?? []).slice(0, TOP_N);
  if (entries.length === 0) {
    throw new Error(
      `No hay parses de ${filters.className} ${filters.specName} para ese jefe, dificultad y parche.`,
    );
  }

  // 2. Las estadísticas solo están en el evento CombatantInfo del pull. Una
  //    consulta por pull distinto devuelve las de los ~20 jugadores del raid.
  const uniqueFights = [...new Map(entries.map(e => [fightKey(e), e])).values()];

  const fightData = new Map<string, Awaited<ReturnType<typeof fetchFightCombatantInfo>>>();
  await mapInBatches(
    uniqueFights,
    BATCH_SIZE,
    async entry => {
      try {
        const info = await withRetry(() =>
          fetchFightCombatantInfo({
            code: entry.report.code,
            fightID: entry.report.fightID,
          }),
        );
        fightData.set(fightKey(entry), info);
      } catch {
        // Sin CombatantInfo el jugador se queda sin stats, pero conserva su
        // equipo (que vino del ranking). No tiramos el análisis entero.
      }
    },
    onProgress,
  );

  // 3. Modelar.
  let withoutStats = 0;
  const builds: CharacterBuild[] = entries.map((entry, i) => {
    const rankingGear = normalizeGear((entry as any).gear);
    const info = fightData.get(fightKey(entry));

    let combatantEvent: any = null;
    if (info) {
      const sourceId = resolveSourceId(info.actors, entry.name, entry.server?.name ?? '');
      if (sourceId !== null) {
        combatantEvent = info.combatants.find(c => c?.sourceID === sourceId) ?? null;
      }
    }

    const gear = combatantEvent
      ? mergeGearSources(rankingGear, normalizeGear(combatantEvent.gear))
      : rankingGear;

    const stats = combatantEvent ? extractStats(combatantEvent) : null;
    if (!stats) withoutStats++;

    return {
      rank: i + 1,
      name: entry.name,
      server: entry.server?.name ?? '',
      region: entry.server?.region ?? filters.region,
      guild: entry.guild?.name ?? null,
      amount: Math.round(entry.amount),
      durationSec: Math.round((entry.duration ?? 0) / 1000),
      reportCode: entry.report.code,
      fightID: entry.report.fightID,
      specID: typeof combatantEvent?.specID === 'number' ? combatantEvent.specID : null,
      // El ilvl del equipo es más fiable que `bracketData`, que WCL redondea.
      itemLevel: averageItemLevel(gear) ?? (entry.bracketData || null),
      gear,
      stats,
    };
  });

  return {
    meta: {
      className: filters.className,
      specName: filters.specName,
      encounterId: filters.encounterId,
      encounterName,
      difficulty: filters.difficulty,
      difficultyName,
      patch: filters.patch,
      region: filters.region,
      metric,
      requested: TOP_N,
      analyzed: builds.length,
      withoutStats,
    },
    builds,
    summary: summarizeBuilds(builds),
  };
}

/** Id del documento de caché. Un análisis depende de estos seis ejes. */
export function analysisCacheId(filters: FilterState): string {
  return [
    'charanalysis',
    filters.className,
    filters.specName,
    filters.encounterId,
    filters.difficulty,
    filters.patch || 'latest',
    filters.region || 'WORLD',
  ].join('_');
}

// ── Build de un log propio ───────────────────────────────────────────────────

export interface OwnCharacterParams {
  code: string;
  fightID: number;
  /** `sourceID` del jugador dentro del pull (lo da `fetchFightPlayers`). */
  actorId: number;
  name: string;
  /** Duración del pull en ms, para informar junto a la build. */
  durationMs?: number;
  /**
   * Índice id → nombre sacado de un Top 20 ya analizado. El log propio solo da
   * ids de objeto, así que sin esto las piezas salen sin nombre.
   */
  itemNames?: Record<number, string>;
}

/**
 * Extrae la build (equipo + estadísticas) de **un** jugador de un pull
 * cualquiera, con el mismo modelo que el Top 20 para que ambos sean comparables.
 *
 * Cuesta una sola consulta: el `CombatantInfo` del pull trae a todos los
 * jugadores y de ahí se escoge el pedido por `sourceID`.
 */
export async function analyzeOwnCharacter(
  params: OwnCharacterParams,
): Promise<CharacterBuild> {
  const info = await withRetry(() =>
    fetchFightCombatantInfo({ code: params.code, fightID: params.fightID }),
  );

  const event = info.combatants.find(c => c?.sourceID === params.actorId) ?? null;
  if (!event) {
    throw new Error(
      `El pull no trae CombatantInfo de ${params.name}. Suele pasar si entró con el combate empezado o si el log se subió sin datos avanzados.`,
    );
  }

  const gear = params.itemNames
    ? applyItemNames(normalizeGear(event.gear), params.itemNames)
    : normalizeGear(event.gear);

  return {
    // No viene de un ranking: 0 marca «este es el tuyo».
    rank: 0,
    name: params.name,
    server: info.actors.find(a => a.id === params.actorId)?.server ?? '',
    region: '',
    guild: null,
    // El DPS/HPS del pull no se calcula aquí: esta función solo mira equipo y
    // estadísticas, que es lo que compara el análisis de personaje.
    amount: 0,
    durationSec: Math.round((params.durationMs ?? 0) / 1000),
    reportCode: params.code,
    fightID: params.fightID,
    specID: typeof event.specID === 'number' ? event.specID : null,
    itemLevel: averageItemLevel(gear),
    gear,
    stats: extractStats(event),
  };
}
