/**
 * Rotación dentro de la ventana de cooldown: qué mete el Top N y qué metes tú.
 * Solo pinta; el cálculo está en `utils/rotationWindows`.
 */
import React, { useState } from 'react';
import { CardNumber } from './CardNumber';
import type { RotationProfile } from '../data/rotationProfiles';
import type {
  RotationAggregate,
  RotationComparison,
  RotationRowComparison,
  RotationRun,
} from '../utils/rotationWindows';

const OK = '#54d196';
const WARN = '#fbbf24';
const BAD = '#f87171';
const DIM = '#64748b';
const ACCENT = '#38bdf8';

const CARD: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: 12,
  padding: 24,
  marginBottom: 20,
};

const H2: React.CSSProperties = {
  color: '#e2e8f0',
  fontSize: 16,
  fontWeight: 600,
  margin: '0 0 4px',
  display: 'flex',
  alignItems: 'center',
};

const H3: React.CSSProperties = {
  color: '#e2e8f0',
  fontSize: 14,
  fontWeight: 600,
  margin: '22px 0 4px',
};

const SUB: React.CSSProperties = {
  color: DIM,
  fontSize: 12.5,
  margin: '0 0 16px',
  lineHeight: 1.55,
};

const TABLE: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
};

const TH: React.CSSProperties = {
  color: '#9ca3af',
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
  textAlign: 'right',
  padding: '8px 10px',
  borderBottom: '1px solid #2a2f3e',
  whiteSpace: 'nowrap',
};

const TD: React.CSSProperties = {
  color: '#cbd5e1',
  padding: '8px 10px',
  borderBottom: '1px solid #1c2233',
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
};

const PILL: React.CSSProperties = {
  display: 'inline-block',
  padding: '2px 8px',
  borderRadius: 999,
  backgroundColor: '#1e293b',
  color: '#94a3b8',
  fontSize: 11,
  marginRight: 6,
};

const BTN: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid #334155',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 11.5,
  color: '#94a3b8',
  cursor: 'pointer',
};

/** Fila de comparación: tu media por ventana contra la del grupo. */
function Row({ r, hasOwn }: { r: RotationRowComparison; hasOwn: boolean }) {
  const color = r.own === null ? DIM : r.outOfRange ? BAD : r.neverUsed ? WARN : OK;
  return (
    <tr>
      <td
        style={{
          ...TD,
          textAlign: 'left',
          color: r.highlighted ? '#e2e8f0' : '#94a3b8',
          fontWeight: r.highlighted ? 600 : 400,
        }}
      >
        {r.name}
      </td>
      <td style={TD}>{r.top.median}</td>
      <td style={{ ...TD, color: DIM, fontSize: 12 }}>
        {r.top.min}–{r.top.max}
      </td>
      {hasOwn && (
        <>
          <td style={{ ...TD, color, fontWeight: 600 }}>{r.own === null ? '—' : r.own}</td>
          <td style={{ ...TD, color: r.diff === null ? DIM : r.diff < 0 ? BAD : OK }}>
            {r.diff === null ? '—' : `${r.diff > 0 ? '+' : ''}${r.diff}`}
          </td>
        </>
      )}
    </tr>
  );
}

export default function RotationPanel({
  cardNumber,
  profile,
  aggregate,
  runs,
  comparison,
  ownName,
  ownRun,
  loading,
  progress,
  error,
  onRetry,
}: {
  cardNumber: number;
  profile: RotationProfile;
  aggregate: RotationAggregate | null;
  runs: RotationRun[];
  comparison: RotationComparison | null;
  ownName: string | null;
  ownRun: RotationRun | null;
  loading: boolean;
  progress: { done: number; total: number } | null;
  error: string | null;
  onRetry: () => void;
}) {
  const [showRuns, setShowRuns] = useState(false);
  const hasOwn = comparison !== null && ownRun !== null;

  return (
    <div style={{ ...CARD, borderColor: aggregate ? '#2a2f3e' : '#334155' }}>
      <h2 style={H2}>
        <CardNumber n={cardNumber} />
        Rotación dentro de {profile.window.label}
      </h2>
      <p style={SUB}>
        Qué mete el Top {aggregate?.sample ?? 20} mientras {profile.window.label} está arriba.
        Todo se cuenta <strong style={{ color: '#94a3b8' }}>por ventana</strong>, no por combate:
        un pull más largo tiene más ventanas y eso no dice nada de la rotación.
      </p>

      {loading && (
        <div style={{ color: ACCENT, fontSize: 13 }}>
          Leyendo eventos de cada pull…{' '}
          {progress ? `${progress.done}/${progress.total}` : ''}
        </div>
      )}

      {error && !loading && (
        <div style={{ color: BAD, fontSize: 13 }}>
          {error}{' '}
          <button type="button" style={BTN} onClick={onRetry}>
            Reintentar
          </button>
        </div>
      )}

      {aggregate && !loading && (
        <>
          {/* ── Forma de la ventana ──────────────────────────────────────── */}
          <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', marginBottom: 6 }}>
            <div>
              <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                ventanas por pull
              </div>
              <div style={{ color: '#e2e8f0', fontSize: 22, fontWeight: 600 }}>
                {aggregate.windowsPerFight.median}
                {hasOwn && (
                  <span
                    style={{
                      color:
                        comparison!.windowsOwn === aggregate.windowsPerFight.median ? OK : WARN,
                      fontSize: 14,
                      marginLeft: 8,
                    }}
                  >
                    tú {comparison!.windowsOwn}
                  </span>
                )}
              </div>
              <div style={{ color: DIM, fontSize: 11.5 }}>
                {aggregate.windowsPerFight.min}–{aggregate.windowsPerFight.max}
              </div>
            </div>
            <div>
              <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                duración de la ventana
              </div>
              <div style={{ color: '#e2e8f0', fontSize: 22, fontWeight: 600 }}>
                {aggregate.windowDurationSec.median}s
                {hasOwn && comparison!.windowDurationOwn.median > 0 && (
                  <span style={{ color: ACCENT, fontSize: 14, marginLeft: 8 }}>
                    tú {comparison!.windowDurationOwn.median}s
                  </span>
                )}
              </div>
              <div style={{ color: DIM, fontSize: 11.5 }}>
                {aggregate.windowDurationSec.min}–{aggregate.windowDurationSec.max}s
              </div>
            </div>
            <div>
              <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                ventanas analizadas
              </div>
              <div style={{ color: '#e2e8f0', fontSize: 22, fontWeight: 600 }}>
                {aggregate.totalWindows}
              </div>
              <div style={{ color: DIM, fontSize: 11.5 }}>
                de {aggregate.sample} parses
                {aggregate.skipped > 0 && ` · ${aggregate.skipped} sin datos`}
              </div>
            </div>
          </div>

          {/* ── Veredicto ────────────────────────────────────────────────── */}
          {hasOwn && (
            <div
              style={{
                backgroundColor: '#0f141f',
                border: `1px solid ${comparison!.notable.length === 0 ? '#1e4536' : '#78350f'}`,
                borderRadius: 8,
                padding: '13px 15px',
                margin: '16px 0 4px',
                fontSize: 13.5,
                lineHeight: 1.6,
                color: '#cbd5e1',
              }}
            >
              {comparison!.notable.length === 0 ? (
                <>
                  <strong style={{ color: OK }}>
                    La rotación de {ownName} encaja con la del grupo.
                  </strong>{' '}
                  Nada de lo que metes por ventana se sale de su rango.
                </>
              ) : (
                <>
                  <strong style={{ color: WARN }}>
                    {comparison!.notable.length} cosa
                    {comparison!.notable.length > 1 ? 's se separan' : ' se separa'} de lo que hace el
                    grupo:
                  </strong>{' '}
                  {comparison!.notable
                    .map(r =>
                      r.neverUsed && !r.outOfRange
                        ? `${r.name} (no lo metes nunca; el grupo, ${r.top.median} por ventana)`
                        : `${r.name} (${r.own} por ventana frente a ${r.top.median}, rango ${r.top.min}–${r.top.max})`,
                    )
                    .join('; ')}
                  .
                </>
              )}
            </div>
          )}

          {/* ── Procs ────────────────────────────────────────────────────── */}
          <h3 style={H3}>Procs consumidos por ventana</h3>
          <p style={SUB}>
            Se cuenta cuándo <em>se gasta</em> el proc, no cuándo salta: que te proquee no sirve
            de nada si lo dejas caducar.
          </p>
          <table style={{ ...TABLE, marginBottom: 4 }}>
            <thead>
              <tr>
                <th style={{ ...TH, textAlign: 'left' }}>Proc</th>
                <th style={TH}>Top (mediana)</th>
                <th style={TH}>Rango</th>
                {hasOwn && <th style={TH}>Tú</th>}
                {hasOwn && <th style={TH}>Dif.</th>}
              </tr>
            </thead>
            <tbody>
              {(hasOwn ? comparison!.procs : aggregate.procs.map(toRow)).map(r => (
                <Row key={r.name} r={r} hasOwn={hasOwn} />
              ))}
            </tbody>
          </table>

          {/* ── Cooldowns de dos tiempos ─────────────────────────────────── */}
          {aggregate.twoStage.map(t => {
            const own = comparison?.twoStage.find(x => x.cast === t.cast) ?? null;
            return (
              <div key={t.cast}>
                <h3 style={H3}>{t.cast}</h3>
                <p style={SUB}>
                  Es un botón de dos tiempos: el primer cast lo activa y deja{' '}
                  <strong style={{ color: '#94a3b8' }}>{t.heldAura}</strong> ({t.holdLabel}), y
                  hay que <strong style={{ color: '#94a3b8' }}>volver a pulsarlo</strong> para
                  soltarlo. En el log son dos casts del mismo hechizo, así que contarlos a pelo da
                  el doble: el grupo registra {t.castsPerFightMedian} casts por pull, que son{' '}
                  <strong style={{ color: '#e2e8f0' }}>{t.usesPerFightMedian} usos reales</strong>.
                </p>
                <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', marginBottom: 14 }}>
                  <div>
                    <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                      usos por pull
                    </div>
                    <div style={{ color: '#e2e8f0', fontSize: 20, fontWeight: 600 }}>
                      {t.usesPerFightMedian}
                      {own && (
                        <span
                          style={{
                            color: own.ownUses === t.usesPerFightMedian ? OK : WARN,
                            fontSize: 14,
                            marginLeft: 8,
                          }}
                        >
                          tú {own.ownUses}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                      cuánto lo aguantan
                    </div>
                    <div style={{ color: '#e2e8f0', fontSize: 20, fontWeight: 600 }}>
                      {t.holdSec ? `${t.holdSec.median}s` : '—'}
                      {own?.ownHoldSec && (
                        <span style={{ color: ACCENT, fontSize: 14, marginLeft: 8 }}>
                          tú {own.ownHoldSec.median}s
                        </span>
                      )}
                    </div>
                    {t.holdSec && (
                      <div style={{ color: DIM, fontSize: 11.5 }}>
                        {t.holdSec.min}–{t.holdSec.max}s entre activarlo y soltarlo
                      </div>
                    )}
                  </div>
                  <div>
                    <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                      en qué ventana lo meten
                    </div>
                    <div style={{ marginTop: 4 }}>
                      {t.windowIndexes.length === 0 ? (
                        <span style={{ color: DIM, fontSize: 13 }}>—</span>
                      ) : (
                        t.windowIndexes.map(w => (
                          <span key={w.index} style={PILL}>
                            {w.index}ª <span style={{ color: ACCENT }}>{w.pct}%</span>
                          </span>
                        ))
                      )}
                      {t.outsideWindowPct > 0 && (
                        <span style={{ ...PILL, color: WARN }}>
                          fuera de ventana {t.outsideWindowPct}%
                        </span>
                      )}
                    </div>
                    {own && (
                      <div style={{ color: DIM, fontSize: 11.5, marginTop: 6 }}>
                        tú:{' '}
                        {own.ownWindows.length === 0
                          ? 'ninguno'
                          : own.ownWindows
                              .map(w => (w === null ? 'fuera' : `${w}ª`))
                              .join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* ── Casts ────────────────────────────────────────────────────── */}
          <h3 style={H3}>Golpes por ventana</h3>
          <p style={SUB}>
            Media de casts dentro de cada ventana. Los primeros son los que define el perfil de la
            spec; debajo, todo lo demás que el grupo lanza ahí dentro.
          </p>
          <table style={TABLE}>
            <thead>
              <tr>
                <th style={{ ...TH, textAlign: 'left' }}>Hechizo</th>
                <th style={TH}>Top (mediana)</th>
                <th style={TH}>Rango</th>
                {hasOwn && <th style={TH}>Tú</th>}
                {hasOwn && <th style={TH}>Dif.</th>}
              </tr>
            </thead>
            <tbody>
              {(hasOwn ? comparison!.casts : aggregate.casts.map(toRow))
                .filter(r => r.highlighted || r.top.median >= 0.5)
                .map(r => (
                  <Row key={r.name} r={r} hasOwn={hasOwn} />
                ))}
            </tbody>
          </table>

          {/* ── Detalle por parse ────────────────────────────────────────── */}
          <div style={{ marginTop: 18 }}>
            <button type="button" style={BTN} onClick={() => setShowRuns(!showRuns)}>
              {showRuns ? 'Ocultar' : 'Ver'} el detalle parse a parse
            </button>
          </div>
          {showRuns && (
            <table style={{ ...TABLE, marginTop: 12 }}>
              <thead>
                <tr>
                  <th style={{ ...TH, textAlign: 'left' }}>#</th>
                  <th style={{ ...TH, textAlign: 'left' }}>Jugador</th>
                  <th style={TH}>Ventanas</th>
                  <th style={TH}>Duración media</th>
                  {aggregate.twoStage.map(t => (
                    <th key={t.cast} style={TH}>
                      {t.cast} (usos)
                    </th>
                  ))}
                  <th style={{ ...TH, textAlign: 'left' }}>Ventanas con el cooldown</th>
                </tr>
              </thead>
              <tbody>
                {[...(ownRun ? [ownRun] : []), ...runs].map(run => {
                  const mine = run.rank === 0;
                  const avg =
                    run.windows.length === 0
                      ? 0
                      : Math.round(
                          (run.windows.reduce((a, w) => a + w.durationSec, 0) /
                            run.windows.length) *
                            10,
                        ) / 10;
                  return (
                    <tr
                      key={`${run.reportCode}-${run.fightID}-${run.name}`}
                      style={mine ? { backgroundColor: '#13203a' } : undefined}
                    >
                      <td style={{ ...TD, textAlign: 'left', color: DIM }}>
                        {mine ? 'tú' : run.rank}
                      </td>
                      <td style={{ ...TD, textAlign: 'left', color: '#e2e8f0' }}>{run.name}</td>
                      <td style={TD}>{run.windows.length}</td>
                      <td style={TD}>{avg}s</td>
                      {aggregate.twoStage.map(t => (
                        <td key={t.cast} style={TD}>
                          {run.twoStage.filter(u => u.cast === t.cast).length}
                        </td>
                      ))}
                      <td style={{ ...TD, textAlign: 'left', color: DIM, fontSize: 12 }}>
                        {run.twoStage
                          .map(u =>
                            u.windowIndex === null
                              ? `fuera (${u.armedSec}s)`
                              : `${u.windowIndex}ª${u.holdSec !== null ? ` · ${u.holdSec}s` : ''}`,
                          )
                          .join(', ') || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <p style={{ ...SUB, margin: '16px 0 0' }}>
            Perfil usado: ventana <strong style={{ color: '#94a3b8' }}>{profile.window.aura}</strong>,
            procs {profile.procs.join(', ')}
            {profile.twoStage.length > 0 &&
              `, cooldowns de dos tiempos ${profile.twoStage.map(t => t.cast).join(', ')}`}
            . Los nombres se cruzan con los del log, que WarcraftLogs devuelve siempre en inglés.
          </p>
        </>
      )}
    </div>
  );
}

/** Sin personaje propio no hay comparación: se pinta solo la columna del grupo. */
function toRow(stat: {
  name: string;
  perWindow: { median: number; min: number; max: number };
  highlighted: boolean;
}): RotationRowComparison {
  return {
    name: stat.name,
    own: null,
    top: stat.perWindow,
    diff: null,
    outOfRange: false,
    neverUsed: false,
    highlighted: stat.highlighted,
  };
}
