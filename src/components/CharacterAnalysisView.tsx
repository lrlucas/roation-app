/**
 * Vista «Análisis de personaje».
 *
 * Reutiliza el `FiltersPanel` de la app (expansión, raid, jefe, clase, spec,
 * dificultad, región, reino y parche) en lugar de montar otro selector, y deja
 * clase y spec desbloqueadas: el análisis es el mismo para cualquiera.
 *
 * El trabajo de verdad está en `characterAnalysis` (qué se pide) y
 * `characterBuild` (cómo se modela); aquí solo hay estado de pantalla y caché.
 */
import React, { useState } from 'react';
import FiltersPanel from './FiltersPanel';
import CharacterAnalysisPanel from './CharacterAnalysisPanel';
import type { FilterState } from '../types/warcraftlogs';
import { analyzeTopCharacters, analysisCacheId, TOP_N } from '../utils/characterAnalysis';
import type { CharacterAnalysisResult } from '../utils/characterAnalysis';
import { readCache, writeCache } from '../utils/firestoreCache';

/** Colección de Firestore con los análisis ya calculados. */
const CACHE_COLLECTION = 'character_analysis_cache';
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

export default function CharacterAnalysisView() {
  const [result, setResult] = useState<CharacterAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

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

      const cacheWarning = await writeCache(
        CACHE_COLLECTION,
        docId,
        analysis,
        CACHE_TTL_DAYS,
      );
      if (cacheWarning) setWarning(cacheWarning);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  const pct = progress && progress.total > 0
    ? Math.round((progress.done / progress.total) * 100)
    : 0;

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

      <div style={{ marginBottom: 20 }}>
        <FiltersPanel onSearch={handleSearch} searching={loading} />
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

      {result && <CharacterAnalysisPanel result={result} />}

      {!result && !loading && !error && (
        <div style={{ ...INTRO, color: '#64748b', fontSize: 13 }}>
          Elige jefe, clase y spec arriba y pulsa «Buscar rankings» para empezar.
        </div>
      )}
    </div>
  );
}
