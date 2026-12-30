/**
 * Vista «Análisis de personaje».
 *
 * Dos entradas, ambas reutilizando componentes que ya existían:
 *  - El `FiltersPanel` de la app para el Top 20 (clase y spec desbloqueadas:
 *    el análisis es el mismo para cualquiera).
 *  - El `ReportPicker` (input del log, lista de pulls, lista de personajes)
 *    para meter tu propio personaje, a través del hook `useReportPicker`.
 *
 * El trabajo de verdad está en `characterAnalysis` (qué se pide) y
 * `characterBuild` (cómo se modela); aquí solo hay estado de pantalla y caché.
 */
import React, { useEffect, useMemo, useState } from 'react';
import FiltersPanel from './FiltersPanel';
import { ReportInputCard, FightsList, FightPlayersList } from './ReportPicker';
import { useReportPicker } from '../hooks/useReportPicker';
import type { FilterState, ReportFight } from '../types/warcraftlogs';
import type { FightPlayer } from '../utils/reportPlayers';
import {
  analyzeTopCharacters,
  analyzeOwnCharacter,
  analysisCacheId,
  TOP_N,
} from '../utils/characterAnalysis';
import type { CharacterAnalysisResult } from '../utils/characterAnalysis';
import { buildItemNameIndex, applyItemNames } from '../utils/characterBuild';
import type { CharacterBuild } from '../utils/characterBuild';
import StatComparisonPanel from './StatComparisonPanel';
import { compareAgainstTop } from '../utils/statComparison';
import { readCache, writeCache } from '../utils/firestoreCache';
import RotationPanel from './RotationPanel';
import { profileFor } from '../data/rotationProfiles';
import {
  analyzeTopRotation,
  analyzeOwnRotation,
  rebuildAggregate,
  rotationCacheId,
} from '../utils/rotationAnalysis';
import type { RotationAnalysisResult } from '../utils/rotationAnalysis';
import { compareRotation } from '../utils/rotationWindows';
import type { RotationRun } from '../utils/rotationWindows';

/** Colección de Firestore con los análisis ya calculados. */
const CACHE_COLLECTION = 'character_analysis_cache';
/** Los resúmenes de rotación van aparte: se calculan y caducan por su cuenta. */
const ROTATION_COLLECTION = 'rotation_analysis_cache';

/** Progreso de una fase lenta: cuántas consultas van de cuántas. */
type Progress = { done: number; total: number } | null;
/** El equipo de un parse ya subido no cambia; 7 días es de sobra. */
const CACHE_TTL_DAYS = 7;

const WRAP: React.CSSProperties = {
  maxWidth: 1180,
  margin: '0 auto',
  padding: '24px 20px 60px',
};

const INTRO: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: 12,
  padding: 24,
  marginBottom: 20,
};

const NOTE: React.CSSProperties = {
  color: '#64748b',
  fontSize: 12.5,
  lineHeight: 1.6,
  margin: '8px 0 0',
};

const ERROR_BOX: React.CSSProperties = {
  backgroundColor: '#2d1b1b',
  border: '1px solid #7f2020',
  borderRadius: 8,
  color: '#f87171',
  fontSize: 13,
  padding: '12px 16px',
  marginBottom: 20,
  whiteSpace: 'pre-wrap',
};

const WARN_BOX: React.CSSProperties = {
  ...ERROR_BOX,
  backgroundColor: '#2a2410',
  border: '1px solid #78350f',
  color: '#fbbf24',
};

const PROGRESS_WRAP: React.CSSProperties = {
  backgroundColor: '#1c2233',
  borderRadius: 999,
  height: 6,
  overflow: 'hidden',
  marginTop: 14,
};

/**
 * Valores con los que se rellena el formulario de búsqueda al elegir pull y
 * personaje. `null` significa «no toques ese campo».
 */
interface Preselection {
  encounterId: number | null;
  difficultyId: number | null;
  className: string | null;
  specName: string | null;
}

const NO_PRESELECTION: Preselection = {
  encounterId: null,
  difficultyId: null,
  className: null,
  specName: null,
};

const SECTION_TITLE: React.CSSProperties = {
  color: '#9ca3af',
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  margin: '28px 0 12px',
};

export default function CharacterAnalysisView() {
  // ── Top 20 ────────────────────────────────────────────────────────────────
  const [result, setResult] = useState<CharacterAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>(null);

  // ── Personaje propio ──────────────────────────────────────────────────────
  const picker = useReportPicker();
  const [ownBuild, setOwnBuild] = useState<CharacterBuild | null>(null);
  const [ownMeta, setOwnMeta] = useState<{ className: string; specName: string } | null>(null);
  const [ownLoading, setOwnLoading] = useState(false);
  const [ownError, setOwnError] = useState<string | null>(null);

  // ── Autorrelleno del formulario ───────────────────────────────────────────
  const [preselection, setPreselection] = useState<Preselection>(NO_PRESELECTION);
  const [pendingPreselection, setPendingPreselection] = useState<Preselection | null>(null);
  const [availableEncounters, setAvailableEncounters] = useState<{ id: number; name: string }[]>([]);
  const [preselectNotice, setPreselectNotice] = useState<string | null>(null);

  /**
   * `FiltersPanel` aplica cada valor en un efecto que depende del valor mismo,
   * así que volver a elegir el mismo personaje tras haber cambiado un select a
   * mano no dispararía nada. Pasamos primero por `NO_PRESELECTION` (que el
   * panel ignora) para que el valor siguiente cuente siempre como un cambio.
   */
  useEffect(() => {
    if (pendingPreselection) {
      setPreselection(pendingPreselection);
      setPendingPreselection(null);
    }
  }, [pendingPreselection]);

  function queuePreselection(next: Preselection) {
    setPreselection(NO_PRESELECTION);
    setPendingPreselection(next);
  }

  /**
   * Jefe y dificultad salen del propio pull. Si el jefe no está en la raid que
   * tiene elegida el formulario, avisamos en vez de dejar el select en blanco:
   * `FiltersPanel` no permite preseleccionar la zona.
   */
  function preselectionForFight(fight: ReportFight, player: FightPlayer | null): Preselection {
    const encounterId = fight.encounterID ?? null;
    const knownHere =
      encounterId !== null && availableEncounters.some(e => e.id === encounterId);

    setPreselectNotice(
      encounterId !== null && !knownHere && availableEncounters.length > 0
        ? `«${fight.name}» no está en la raid seleccionada abajo. Elige la raid correcta y el jefe se podrá seleccionar.`
        : null,
    );

    return {
      encounterId: knownHere ? encounterId : null,
      difficultyId: fight.difficulty ?? null,
      className: player?.className || null,
      specName: player?.specName || null,
    };
  }

  /** Nombres de objeto que aporta el Top 20; el log suelto solo da ids. */
  const itemNames = useMemo(
    () => (result ? buildItemNameIndex(result.builds) : {}),
    [result],
  );

  /**
   * Los nombres se aplican aquí y no al analizar el log, porque en el flujo
   * normal se elige el personaje *antes* de buscar el ranking: si se fijaran en
   * ese momento, el índice aún estaría vacío y el equipo saldría casi entero
   * sin nombre. Recalculándolo, los nombres aparecen en cuanto llega el Top 20.
   */
  const ownBuildNamed = useMemo(
    () => (ownBuild ? { ...ownBuild, gear: applyItemNames(ownBuild.gear, itemNames) } : null),
    [ownBuild, itemNames],
  );

  /**
   * La comparación necesita las dos mitades: tu personaje y el Top 20 ya
   * cargado. Si falta cualquiera de las dos, no se muestra nada.
   */
  const comparison = useMemo(
    () => (ownBuildNamed && result ? compareAgainstTop(ownBuildNamed, result.builds) : null),
    [ownBuildNamed, result],
  );

  // ── Rotación ───────────────────────────────────────────────────────────────

  /**
   * Perfil de rotación de la spec analizada. Solo hay perfil de las specs que
   * se han modelado; para el resto la tarjeta lo dice en vez de inventarse una
   * ventana que no existe.
   */
  const rotationProfile = useMemo(
    () => (result ? profileFor(result.meta.className, result.meta.specName) : null),
    [result],
  );

  const [rotation, setRotation] = useState<RotationAnalysisResult | null>(null);
  const [rotationLoading, setRotationLoading] = useState(false);
  const [rotationProgress, setRotationProgress] = useState<Progress>(null);
  const [rotationError, setRotationError] = useState<string | null>(null);
  /** Se incrementa al pulsar «Reintentar», para relanzar el efecto. */
  const [rotationAttempt, setRotationAttempt] = useState(0);

  /**
   * La rotación se lanza sola en cuanto hay Top 20, porque sin ella la tarjeta
   * no enseña nada. Son ~20 consultas más, de ahí la caché aparte: la segunda
   * vez es instantánea.
   */
  useEffect(() => {
    if (!result || !rotationProfile) {
      setRotation(null);
      setRotationError(null);
      return;
    }

    let cancelled = false;
    const profile = rotationProfile;
    const docId = rotationCacheId(result.meta, profile);

    (async () => {
      setRotationLoading(true);
      setRotationError(null);
      setRotation(null);
      try {
        const cached = await readCache<{ runs: RotationRun[] }>(ROTATION_COLLECTION, docId);
        if (cached?.payload?.runs?.length) {
          // El agregado se recalcula al leer: así se puede cambiar cómo se
          // resume sin tener que invalidar lo guardado.
          if (!cancelled) setRotation(rebuildAggregate(cached.payload.runs, profile));
          return;
        }

        const analysis = await analyzeTopRotation({
          builds: result.builds,
          profile,
          onProgress: (done, total) => {
            if (!cancelled) setRotationProgress({ done, total });
          },
        });
        if (cancelled) return;
        setRotation(analysis);
        await writeCache(ROTATION_COLLECTION, docId, { runs: analysis.runs }, CACHE_TTL_DAYS);
      } catch (err) {
        if (!cancelled) setRotationError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) {
          setRotationLoading(false);
          setRotationProgress(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [result, rotationProfile, rotationAttempt]);

  /** La rotación del personaje propio: una sola consulta, no se cachea. */
  const [ownRun, setOwnRun] = useState<RotationRun | null>(null);
  useEffect(() => {
    if (!ownBuild || !rotationProfile) {
      setOwnRun(null);
      return;
    }
    let cancelled = false;
    analyzeOwnRotation(ownBuild, rotationProfile)
      .then(run => {
        if (!cancelled) setOwnRun(run);
      })
      .catch(() => {
        // Sin eventos del pull propio la tarjeta se queda con la columna del
        // grupo, que sigue valiendo.
        if (!cancelled) setOwnRun(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ownBuild, rotationProfile]);

  const rotationComparison = useMemo(
    () => (ownRun && rotation ? compareRotation(ownRun, rotation.aggregate) : null),
    [ownRun, rotation],
  );

  /**
   * Comparar contra el ranking de otra spec no dice nada, así que se avisa en
   * vez de pintar números que invitan a conclusiones falsas.
   */
  const specMismatch =
    ownMeta && result
      ? ownMeta.className !== result.meta.className || ownMeta.specName !== result.meta.specName
      : false;

  async function handleSearch(
    filters: FilterState,
    encounterName: string,
    difficultyName: string,
  ) {
    setLoading(true);
    setError(null);
    setWarning(null);
    setFromCache(null);
    setResult(null);
    setProgress(null);

    const docId = analysisCacheId(filters);

    try {
      const cached = await readCache<CharacterAnalysisResult>(CACHE_COLLECTION, docId);
      if (cached) {
        setResult(cached.payload);
        setFromCache(cached.fetchedAt);
        return;
      }

      const analysis = await analyzeTopCharacters({
        filters,
        encounterName,
        difficultyName,
        onProgress: (done, total) => setProgress({ done, total }),
      });

      setResult(analysis);

      const cacheWarning = await writeCache(CACHE_COLLECTION, docId, analysis, CACHE_TTL_DAYS);
      if (cacheWarning) setWarning(cacheWarning);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  async function handleSelectFight(fight: ReportFight) {
    setOwnBuild(null);
    setOwnError(null);
    // El jefe y la dificultad ya se saben con el pull; la clase y la spec
    // esperan a que elija personaje.
    queuePreselection(preselectionForFight(fight, null));
    await picker.selectFight(fight);
  }

  async function handleSelectPlayer(player: FightPlayer) {
    picker.selectPlayer(player);
    if (picker.selectedFight) {
      // Se reaplica todo (jefe, dificultad, clase y spec) para que tras elegir
      // personaje el formulario quede listo con un solo clic en «Buscar».
      queuePreselection(preselectionForFight(picker.selectedFight, player));
    }
    if (!picker.code || !picker.selectedFight) return;

    setOwnLoading(true);
    setOwnError(null);
    setOwnBuild(null);

    try {
      const build = await analyzeOwnCharacter({
        code: picker.code,
        fightID: picker.selectedFight.id,
        actorId: player.id,
        name: player.name,
        durationMs: picker.selectedFight.endTime - picker.selectedFight.startTime,
        itemNames,
      });
      setOwnBuild(build);
      setOwnMeta({ className: player.className, specName: player.specName });
    } catch (err) {
      setOwnError(err instanceof Error ? err.message : String(err));
    } finally {
      setOwnLoading(false);
    }
  }

  const pct =
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div style={WRAP}>
      <div style={INTRO}>
        <h2 style={{ color: '#e2e8f0', fontSize: 18, fontWeight: 600, margin: 0 }}>
          Análisis de personaje
        </h2>
        <p style={NOTE}>
          Coge los {TOP_N} mejores parses de la clase y spec que elijas en un jefe y te enseña con
          qué van: estadísticas, equipo pieza a pieza, encantamientos y gemas. Funciona igual para
          cualquier clase — no hay nada específico de una spec.
        </p>
        <p style={NOTE}>
          La primera vez son ~{TOP_N + 1} consultas a WarcraftLogs (una para el ranking, que ya trae
          el equipo, y una por pull para las estadísticas); después sale de caché.
        </p>
      </div>

      {/* ── Tu log ───────────────────────────────────────────────────────── */}
      <div style={SECTION_TITLE}>Tu personaje (opcional)</div>

      <div style={{ marginBottom: 20 }}>
        <ReportInputCard
          value={picker.input}
          onChange={picker.setInput}
          onLoad={picker.loadReport}
          loading={picker.loadingFights}
          error={picker.error}
          title="Añadir tu log de WarcraftLogs"
          description="Pega el link de tu reporte, elige el pull y después tu personaje para ver tu equipo, gemas, encantamientos y estadísticas con el mismo formato que el Top 20."
        />
      </div>

      {picker.fights.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <FightsList
            fights={picker.fights}
            selectedFightId={picker.selectedFight?.id ?? null}
            onSelectFight={handleSelectFight}
            separateWipesByPhase={false}
            onToggleSeparateWipes={() => {}}
            getPhaseName={picker.getPhaseName}
          />
        </div>
      )}

      {picker.selectedFight && (
        <div style={{ marginBottom: 20 }}>
          <FightPlayersList
            players={picker.players}
            loading={picker.loadingPlayers}
            onSelectPlayer={handleSelectPlayer}
            selectedPlayerId={picker.selectedPlayer?.id ?? null}
            title="Personajes del pull"
            description="Haz clic en tu personaje para analizar su equipo y sus estadísticas."
          />
        </div>
      )}

      {ownLoading && (
        <div style={{ ...INTRO, color: '#cbd5e1', fontSize: 13.5 }}>
          Leyendo el equipo y las estadísticas del pull…
        </div>
      )}
      {ownError && <div style={ERROR_BOX}>{ownError}</div>}
      {ownBuildNamed && ownMeta && !result && (
        <div style={{ ...INTRO, color: '#64748b', fontSize: 13 }}>
          Personaje cargado: <strong style={{ color: '#e2e8f0' }}>{ownBuildNamed.name}</strong> (
          {ownMeta.className} {ownMeta.specName}). Busca los rankings abajo para compararlo.
        </div>
      )}

      {/* ── Top 20 ───────────────────────────────────────────────────────── */}
      <div style={SECTION_TITLE}>Top {TOP_N} mundial</div>

      {preselectNotice && <div style={WARN_BOX}>{preselectNotice}</div>}

      <div style={{ marginBottom: 20 }}>
        {/* Sin `lockClassSpec`: los campos se rellenan solos al elegir
            personaje, pero siguen siendo editables a mano. */}
        <FiltersPanel
          onSearch={handleSearch}
          searching={loading}
          preselectedEncounterId={preselection.encounterId}
          preselectedDifficultyId={preselection.difficultyId}
          preselectedClassName={preselection.className}
          preselectedSpecName={preselection.specName}
          onLoadEncounters={setAvailableEncounters}
        />
      </div>

      {loading && (
        <div style={INTRO}>
          <div style={{ color: '#cbd5e1', fontSize: 13.5 }}>
            {progress
              ? `Leyendo estadísticas de los pulls… ${progress.done}/${progress.total}`
              : 'Pidiendo el ranking y el equipo…'}
          </div>
          <div style={PROGRESS_WRAP}>
            <div
              style={{
                width: `${progress ? pct : 8}%`,
                height: '100%',
                backgroundColor: '#38bdf8',
                transition: 'width 0.3s',
              }}
            />
          </div>
        </div>
      )}

      {error && <div style={ERROR_BOX}>{error}</div>}
      {warning && <div style={WARN_BOX}>{warning}</div>}

      {fromCache && (
        <div style={{ ...NOTE, marginBottom: 14 }}>
          Resultado de caché, calculado el {new Date(fromCache).toLocaleString()}.
        </div>
      )}

      {specMismatch && ownMeta && result && (
        <div style={WARN_BOX}>
          Tu personaje es {ownMeta.className} {ownMeta.specName} y el ranking cargado es{' '}
          {result.meta.className} {result.meta.specName}. No se compara: los rangos de otra spec no
          sirven de referencia. Cambia la clase y la spec del formulario y vuelve a buscar.
        </div>
      )}

      {comparison && ownBuildNamed && result && !specMismatch && (
        <StatComparisonPanel
          result={comparison}
          ownName={ownBuildNamed.name}
          own={ownBuildNamed}
          top={result.builds}
          cardNumber={1}
        />
      )}

      {result && rotationProfile && (
        <RotationPanel
          cardNumber={comparison && !specMismatch ? 2 : 1}
          profile={rotationProfile}
          aggregate={rotation?.aggregate ?? null}
          runs={rotation?.runs ?? []}
          comparison={rotationComparison}
          ownName={ownBuildNamed?.name ?? null}
          ownRun={specMismatch ? null : ownRun}
          loading={rotationLoading}
          progress={rotationProgress}
          error={rotationError}
          onRetry={() => setRotationAttempt(n => n + 1)}
        />
      )}

      {result && !rotationProfile && (
        <div style={{ ...INTRO, color: '#64748b', fontSize: 13 }}>
          Todavía no hay perfil de rotación para {result.meta.className} {result.meta.specName}.
          Un perfil son cuatro listas de nombres (el aura que abre la ventana, los procs que se
          consumen, los cooldowns de dos tiempos y los golpes a destacar); el motor que los cuenta
          ya es común a todas las specs.
        </div>
      )}

      {!result && !loading && !error && (
        <div style={{ ...INTRO, color: '#64748b', fontSize: 13 }}>
          Elige jefe, clase y spec arriba y pulsa «Buscar rankings» para empezar.
        </div>
      )}
    </div>
  );
}
