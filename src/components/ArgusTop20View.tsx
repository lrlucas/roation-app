import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../api/firebase';
import { getExpansions, getZones, getRankings, fetchArgusEvents, WORLD_REGION } from '../api/warcraftlogs';
import type { Expansion, Zone, RankingEntry } from '../types/warcraftlogs';
import { REGIONS, CURRENT_SEASON, ALLOWED_ZONE_IDS } from '../data/wowData';
import { analyzeArgusWindows } from '../utils/demoWarlockAnalyzerUtils';
import { buildArgusPlayerResult, summarizeArgusPlayers } from '../utils/argusArchetypes';
import type { ArgusPlayerResult } from '../utils/argusArchetypes';
import ArgusTop20Panel from './ArgusTop20Panel';
import type { ArgusTop20Meta } from './ArgusTop20Panel';

// ── Constantes ────────────────────────────────────────────────────────────────

/** Cuántos parses del ranking se analizan. */
const TOP_N = 20;
/** Parses en paralelo. Mismo lote que el Analizador: respeta el rate limit de WCL. */
const BATCH_SIZE = 5;
/** Colección de Firestore con el análisis ya calculado. */
const CACHE_COLLECTION = 'argus_top20_cache';
/** Los rankings de un parche cerrado no cambian; 7 días es de sobra. */
const CACHE_TTL_DAYS = 7;

const ACCENT = '#a855f7';
const DIM = '#64748b';

const CARD: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: '12px',
  padding: '24px',
  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
};

const LABEL: React.CSSProperties = {
  display: 'block',
  color: '#9ca3af',
  fontSize: '12px',
  fontWeight: 600,
  marginBottom: '6px',
};

const SELECT: React.CSSProperties = {
  width: '100%',
  backgroundColor: '#0d1117',
  border: '1px solid #2e3650',
  borderRadius: '6px',
  color: '#e2e8f0',
  fontSize: '13px',
  padding: '9px 10px',
  outline: 'none',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Firestore rechaza `undefined`; lo normalizamos a null antes de escribir. */
function stripUndefined(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = stripUndefined(inner);
    }
    return out;
  }
  return value;
}

function cacheDocId(encounterId: number, difficulty: number, patch: string, region: string): string {
  return `argus_${encounterId}_${difficulty}_${patch}_${region}`;
}

/**
 * Reintenta con backoff. La API de WCL devuelve 502 de forma intermitente
 * (observado varias veces analizando un solo Top 20), y como este análisis hace
 * ~41 consultas, sin reintento un fallo puntual tiraba el análisis completo o
 * descartaba un parse que sí existía.
 */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise(resolve => setTimeout(resolve, 600 * (i + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Dificultad con la que arranca el selector: Mítico. WCL no garantiza el orden
 * de `difficulties` (en The Venomous Abyss llegan de mayor a menor, así que
 * coger la última daba LFR), por eso se busca el id 5 y solo se cae al mayor
 * disponible si la zona no lo tiene.
 */
function pickDefaultDifficulty(zone: Zone | null | undefined): number | null {
  const diffs = zone?.difficulties ?? [];
  if (diffs.length === 0) return null;
  const mythic = diffs.find(d => d.id === 5);
  if (mythic) return mythic.id;
  return diffs.reduce((best, d) => (d.id > best ? d.id : best), diffs[0].id);
}

// ── Componente ────────────────────────────────────────────────────────────────

export default function ArgusTop20View() {
  // Datos remotos del selector
  const [zones, setZones] = useState<Zone[]>([]);
  const [loadingZones, setLoadingZones] = useState(false);
  const [selectorError, setSelectorError] = useState<string | null>(null);

  // Selección
  const [zoneId, setZoneId] = useState<number | null>(null);
  const [encounterId, setEncounterId] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<number | null>(null);
  const [region, setRegion] = useState<string>(WORLD_REGION);
  const [patch, setPatch] = useState<string>('');
  const [partitionId, setPartitionId] = useState<number | null>(null);

  // Resultado
  const [players, setPlayers] = useState<ArgusPlayerResult[] | null>(null);
  const [meta, setMeta] = useState<ArgusTop20Meta | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);

  // ── Carga del selector: expansión → zonas (+ partitions) ────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoadingZones(true);
    setSelectorError(null);

    (async () => {
      try {
        const expansions: Expansion[] = await getExpansions();
        const midnight =
          expansions.find(e => e.name.toLowerCase().includes('midnight')) ??
          [...expansions].sort((a, b) => b.id - a.id)[0];
        if (!midnight) throw new Error('No se pudo resolver la expansión actual.');

        const allZones = await getZones(midnight.id);
        if (cancelled) return;

        const filtered = allZones.filter(z => ALLOWED_ZONE_IDS.includes(z.id));
        setZones(filtered);

        const raid = filtered.find(z => z.id === CURRENT_SEASON.raidZoneId) ?? filtered[0];
        if (raid) {
          setZoneId(raid.id);
          setDifficulty(pickDefaultDifficulty(raid));
        }
      } catch (err) {
        if (!cancelled) setSelectorError(err instanceof Error ? err.message : 'Error cargando las zonas.');
      } finally {
        if (!cancelled) setLoadingZones(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const selectedZone = useMemo(() => zones.find(z => z.id === zoneId) ?? null, [zones, zoneId]);

  // Mantener el parche alineado con las particiones de la zona elegida (igual que
  // el panel de filtros: un parche nuevo no necesita cambios de código).
  useEffect(() => {
    if (!selectedZone?.partitions?.length) return;
    const stillValid = selectedZone.partitions.some(p => p.compactName === patch);
    if (!stillValid) {
      const def = selectedZone.partitions.find(p => p.default) ?? selectedZone.partitions.at(-1)!;
      setPatch(def.compactName);
      setPartitionId(def.id);
    }
  }, [selectedZone, patch]);

  const difficultyName = useMemo(
    () => selectedZone?.difficulties.find(d => d.id === difficulty)?.name ?? `Dificultad ${difficulty}`,
    [selectedZone, difficulty],
  );
  const encounterName = useMemo(
    () => selectedZone?.encounters.find(e => e.id === encounterId)?.name ?? '',
    [selectedZone, encounterId],
  );

  const canAnalyze = !!encounterId && !!difficulty && !!patch && !analyzing;

  // ── Análisis ────────────────────────────────────────────────────────────────

  const resetResult = () => {
    setPlayers(null);
    setMeta(null);
    setAnalysisError(null);
    setCacheWarning(null);
    setProgress(0);
  };

  const runAnalysis = async (bypassCache = false) => {
    if (!encounterId || !difficulty || !patch) return;
    resetResult();
    setAnalyzing(true);

    const docId = cacheDocId(encounterId, difficulty, patch, region);

    try {
      // 1. Caché de Firestore.
      if (!bypassCache) {
        try {
          const snap = await getDoc(doc(db, CACHE_COLLECTION, docId));
          const cached = snap.exists() ? snap.data() : null;
          if (cached?.meta?.expires_at && new Date().toISOString() < cached.meta.expires_at) {
            setPlayers(cached.players as ArgusPlayerResult[]);
            setMeta({
              encounterName: cached.meta.encounter_name || encounterName,
              difficultyName: cached.meta.difficulty_name || difficultyName,
              region: cached.meta.region || region,
              patch: cached.meta.patch || patch,
              fetchedAt: cached.meta.fetched_at ?? null,
              fromCache: true,
              failed: cached.meta.failed ?? 0,
            });
            setAnalyzing(false);
            return;
          }
        } catch (err) {
          // La caché es un extra: si falla, se baja todo de WCL igualmente.
          setCacheWarning(
            `No se pudo leer la caché (${err instanceof Error ? err.message : 'error desconocido'}); se bajan los parses de WarcraftLogs.`,
          );
        }
      }

      // 2. Top 20 del ranking. Demonology es la única spec con Dominion of Argus.
      const rankingsData = await withRetry(() =>
        getRankings({
          encounterId,
          difficulty,
          className: 'Warlock',
          specName: 'Demonology',
          region,
          partition: partitionId,
          metric: 'dps',
        }),
      );

      const entries: RankingEntry[] = (rankingsData?.rankings || []).slice(0, TOP_N);
      if (entries.length === 0) {
        setAnalysisError(
          'El ranking no devolvió ningún parse de Demonology para este jefe, dificultad y parche. Prueba con otra dificultad o el ranking mundial.',
        );
        return;
      }

      // 3. Ventanas de Argus de cada parse, en lotes.
      const results: ArgusPlayerResult[] = [];
      let failed = 0;

      for (let i = 0; i < entries.length; i += BATCH_SIZE) {
        const batch = entries.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (entry, idxInBatch) => {
            try {
              const response = await withRetry(() =>
                fetchArgusEvents({
                  code: entry.report.code,
                  fightID: entry.report.fightID,
                  playerName: entry.name,
                }),
              );
              const windows = analyzeArgusWindows(
                response.events,
                response.fightStartTime,
                response.fightEndTime,
              );
              results.push(
                buildArgusPlayerResult({
                  rank: entry.rank ?? i + idxInBatch + 1,
                  name: entry.name,
                  realm: entry.server?.name || 'Desconocido',
                  region: entry.server?.region || region,
                  reportCode: entry.report.code,
                  fightID: entry.report.fightID,
                  amount: Math.round(entry.amount || 0),
                  ilvl: entry.bracketData || 0,
                  durationMs: entry.duration || (response.fightEndTime - response.fightStartTime),
                  windows,
                }),
              );
            } catch (err) {
              failed++;
              console.error(`No se pudo analizar el parse de ${entry.name}:`, err);
            }
          }),
        );
        setProgress(Math.round((Math.min(entries.length, i + BATCH_SIZE) / entries.length) * 100));
      }

      if (results.length === 0) {
        setAnalysisError(
          'No se pudo analizar ninguno de los parses del Top 20 (logs privados, errores de conexión o límite de la API de WarcraftLogs).',
        );
        return;
      }

      results.sort((a, b) => a.rank - b.rank);

      const fetchedAt = new Date();
      const expiresAt = new Date(fetchedAt);
      expiresAt.setDate(fetchedAt.getDate() + CACHE_TTL_DAYS);

      const newMeta: ArgusTop20Meta = {
        encounterName,
        difficultyName,
        region,
        patch,
        fetchedAt: fetchedAt.toISOString(),
        fromCache: false,
        failed,
      };

      setPlayers(results);
      setMeta(newMeta);

      // 4. Guardar en caché. Un fallo aquí no invalida el análisis ya mostrado.
      try {
        await setDoc(
          doc(db, CACHE_COLLECTION, docId),
          stripUndefined({
            meta: {
              fetched_at: fetchedAt.toISOString(),
              expires_at: expiresAt.toISOString(),
              encounter_id: encounterId,
              encounter_name: encounterName,
              difficulty,
              difficulty_name: difficultyName,
              region,
              patch,
              sample_size: results.length,
              failed,
            },
            players: results,
          }),
        );
      } catch (err) {
        setCacheWarning(
          `El análisis se completó pero no se pudo guardar en caché (${err instanceof Error ? err.message : 'error desconocido'}).`,
        );
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Error desconocido durante el análisis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const summary = useMemo(() => (players ? summarizeArgusPlayers(players) : null), [players]);

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Encabezado */}
      <div style={{ ...CARD, paddingBottom: '20px' }}>
        <h2 style={{ color: '#f8fafc', fontSize: '18px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
          <span style={{ color: ACCENT }}>◆</span>
          Top 20 en la ventana de Dominion of Argus
        </h2>
        <p style={{ color: '#94a3b8', fontSize: '13px', margin: '8px 0 0', lineHeight: 1.6, maxWidth: '820px' }}>
          Analiza los {TOP_N} mejores parses de <strong style={{ color: '#cbd5e1' }}>Demonology</strong> de un jefe y los
          agrupa por lo que hacen dentro de la ventana de <strong style={{ color: '#cbd5e1' }}>Dominion of Argus</strong>:
          invocar Dreadstalkers, implosionar, o solo Hand of Gul&rsquo;dan y Demonbolt. Elige el jefe y la dificultad; la
          región puede ser una sola o el ranking mundial.
        </p>
      </div>

      {/* Selector */}
      <div style={CARD}>
        {selectorError && (
          <div style={{ color: '#f87171', fontSize: '13px', marginBottom: '16px', whiteSpace: 'pre-wrap' }}>{selectorError}</div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '16px 20px' }}>
          <div>
            <label style={LABEL}>Zona</label>
            <select
              style={SELECT}
              value={zoneId ?? ''}
              disabled={loadingZones}
              onChange={e => {
                const id = Number(e.target.value) || null;
                const zone = zones.find(z => z.id === id) ?? null;
                setZoneId(id);
                setEncounterId(null);
                setDifficulty(pickDefaultDifficulty(zone));
                resetResult();
              }}
            >
              <option value="">{loadingZones ? 'Cargando…' : 'Elige una zona'}</option>
              {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </div>

          <div>
            <label style={LABEL}>Jefe</label>
            <select
              style={SELECT}
              value={encounterId ?? ''}
              disabled={!selectedZone}
              onChange={e => { setEncounterId(Number(e.target.value) || null); resetResult(); }}
            >
              <option value="">Elige un jefe</option>
              {(selectedZone?.encounters || []).map(enc => (
                <option key={enc.id} value={enc.id}>{enc.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={LABEL}>Dificultad</label>
            <select
              style={SELECT}
              value={difficulty ?? ''}
              disabled={!selectedZone}
              onChange={e => { setDifficulty(Number(e.target.value) || null); resetResult(); }}
            >
              {(selectedZone?.difficulties || []).map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={LABEL}>Región</label>
            <select
              style={SELECT}
              value={region}
              onChange={e => { setRegion(e.target.value); resetResult(); }}
            >
              <option value={WORLD_REGION}>Mundial</option>
              {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <div>
            <label style={LABEL}>Parche</label>
            <select
              style={SELECT}
              value={patch}
              disabled={!selectedZone?.partitions?.length}
              onChange={e => {
                const p = selectedZone?.partitions?.find(x => x.compactName === e.target.value);
                setPatch(e.target.value);
                setPartitionId(p?.id ?? null);
                resetResult();
              }}
            >
              {(selectedZone?.partitions || []).map(p => (
                <option key={p.id} value={p.compactName}>{p.compactName}{p.default ? ' (actual)' : ''}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '20px', flexWrap: 'wrap' }}>
          <button
            onClick={() => void runAnalysis(false)}
            disabled={!canAnalyze}
            style={{
              backgroundColor: canAnalyze ? ACCENT : '#2e3650',
              border: 'none',
              borderRadius: '6px',
              color: canAnalyze ? '#0d1117' : '#64748b',
              fontSize: '13px',
              fontWeight: 700,
              padding: '10px 18px',
              cursor: canAnalyze ? 'pointer' : 'not-allowed',
            }}
          >
            {analyzing ? `Analizando… ${progress}%` : `Analizar Top ${TOP_N}`}
          </button>

          {players && !analyzing && (
            <button
              onClick={() => void runAnalysis(true)}
              style={{
                backgroundColor: 'transparent',
                border: '1px solid #2e3650',
                borderRadius: '6px',
                color: '#94a3b8',
                fontSize: '12px',
                fontWeight: 600,
                padding: '9px 14px',
                cursor: 'pointer',
              }}
            >
              Recargar ignorando la caché
            </button>
          )}

          <span style={{ color: DIM, fontSize: '11px' }}>
            La primera vez son ~{TOP_N * 2 + 1} consultas a WarcraftLogs; después sale de caché.
          </span>
        </div>

        {analyzing && (
          <div style={{ marginTop: '16px', height: '6px', backgroundColor: '#0d1117', borderRadius: '3px', overflow: 'hidden', border: '1px solid #243044' }}>
            <div style={{ width: `${progress}%`, height: '100%', backgroundColor: ACCENT, transition: 'width 0.3s' }} />
          </div>
        )}
      </div>

      {cacheWarning && (
        <div style={{ ...CARD, color: '#fbbf24', fontSize: '12px' }}>{cacheWarning}</div>
      )}
      {analysisError && (
        <div style={{ ...CARD, color: '#f87171', fontSize: '13px', whiteSpace: 'pre-wrap' }}>{analysisError}</div>
      )}

      {players && summary && meta && (
        <ArgusTop20Panel summary={summary} players={players} meta={meta} />
      )}

      {!players && !analyzing && !analysisError && (
        <div style={{ ...CARD, textAlign: 'center', color: '#6b7280', fontSize: '14px', padding: '48px' }}>
          Elige un jefe y pulsa «Analizar Top {TOP_N}» para empezar.
        </div>
      )}
    </div>
  );
}
