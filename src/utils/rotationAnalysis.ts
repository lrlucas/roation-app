/**
 * Orquestador del análisis de rotación: decide qué le pide a WarcraftLogs y en
 * qué orden, y deja el cálculo a `rotationWindows` y el guardado a
 * `firestoreCache`.
 *
 * Coste: **1 consulta por parse**. Los eventos no vienen en el ranking y cada
 * uno de los 20 está en un pull distinto, así que son ~20 la primera vez más 1
 * para el personaje propio; después sale de caché.
 *
 * Lo que se cachea son los `RotationRun` (el resumen por parse), no los eventos
 * crudos: un pull son ~700 eventos y veinte no cabrían en un documento de
 * Firestore. Además el agregado se recalcula al leer, así que se puede cambiar
 * cómo se resume sin invalidar lo guardado.
 */
import { fetchRotationEvents } from '../api/warcraftlogs';
import { withRetry, mapInBatches } from './async';
import { aurasOf } from '../data/rotationProfiles';
import type { RotationProfile } from '../data/rotationProfiles';
import { analyzeRun, aggregateRuns } from './rotationWindows';
import type { RotationRun, RotationAggregate } from './rotationWindows';
import type { CharacterBuild } from './characterBuild';

/** Parses en paralelo. Igual que el resto de análisis: más alto da 429/502. */
const BATCH_SIZE = 5;

export interface RotationAnalysisResult {
  aggregate: RotationAggregate;
  /** Un resumen por parse, para poder enseñar el detalle jugador a jugador. */
  runs: RotationRun[];
}

export interface AnalyzeRotationParams {
  builds: CharacterBuild[];
  profile: RotationProfile;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Baja los eventos de un parse y lo resume. Devuelve null si falla: un pull
 * que no se pueda leer deja al grupo con un parse menos, no tumba el análisis.
 */
async function runFor(
  build: CharacterBuild,
  profile: RotationProfile,
): Promise<RotationRun | null> {
  try {
    const events = await withRetry(() =>
      fetchRotationEvents({
        code: build.reportCode,
        fightID: build.fightID,
        playerName: build.name,
        auraNames: aurasOf(profile),
      }),
    );
    return analyzeRun(
      {
        name: build.name,
        rank: build.rank,
        reportCode: build.reportCode,
        fightID: build.fightID,
        fightDurationMs: events.fightDurationMs,
        casts: events.casts,
        auras: events.auras,
      },
      profile,
    );
  } catch {
    return null;
  }
}

export async function analyzeTopRotation(
  params: AnalyzeRotationParams,
): Promise<RotationAnalysisResult> {
  const { builds, profile, onProgress } = params;

  const results = await mapInBatches(
    builds,
    BATCH_SIZE,
    build => runFor(build, profile),
    onProgress,
  );

  const runs = results.filter((r): r is RotationRun => r !== null);
  if (runs.length === 0) {
    throw new Error(
      'No se pudo leer ningún parse del Top 20. Puede que los logs no tengan eventos públicos.',
    );
  }

  return { runs, aggregate: aggregateRuns(runs, profile) };
}

/** El mismo análisis para un solo parse: el del personaje seleccionado. */
export async function analyzeOwnRotation(
  build: CharacterBuild,
  profile: RotationProfile,
): Promise<RotationRun> {
  const run = await runFor(build, profile);
  if (!run) {
    throw new Error(`No se pudieron leer los eventos del pull de ${build.name}.`);
  }
  return run;
}

/** Recalcula el agregado a partir de lo cacheado. */
export function rebuildAggregate(
  runs: RotationRun[],
  profile: RotationProfile,
): RotationAnalysisResult {
  return { runs, aggregate: aggregateRuns(runs, profile) };
}

/**
 * Id del documento de caché. Lleva los mismos ejes que el análisis de equipo
 * más la versión del perfil: si se cambia qué auras se piden, lo guardado ya no
 * vale.
 */
export function rotationCacheId(
  axes: { encounterId: number; difficulty: number; patch: string; region: string },
  profile: RotationProfile,
): string {
  return [
    'rotation',
    profile.className,
    profile.specName,
    axes.encounterId,
    axes.difficulty,
    axes.patch || 'latest',
    axes.region || 'WORLD',
    // Cuenta de auras pedidas: cambia si se toca el perfil.
    `a${aurasOf(profile).length}`,
  ].join('_');
}
