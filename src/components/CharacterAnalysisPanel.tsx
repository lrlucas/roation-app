/**
 * Presentación del análisis de personaje. Solo pinta: recibe el resultado ya
 * calculado por `characterAnalysis` y no sabe de qué clase ni spec es, así que
 * sirve igual para cualquiera que se añada después.
 */
import React, { useMemo, useState } from 'react';
import { CardNumber, cardCounter } from './CardNumber';
import type { CharacterAnalysisResult } from '../utils/characterAnalysis';
import type { CharacterBuild, GearPiece, Distribution } from '../utils/characterBuild';
import { useItemIndex } from '../hooks/useItemIndex';
import type { ItemIndex } from '../hooks/useItemIndex';

const ACCENT = '#38bdf8';
const DIM = '#64748b';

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
};

const SUB: React.CSSProperties = {
  color: DIM,
  fontSize: 12.5,
  margin: '0 0 18px',
  lineHeight: 1.5,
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
  textAlign: 'left',
  padding: '8px 10px',
  borderBottom: '1px solid #2a2f3e',
  whiteSpace: 'nowrap',
};

const TD: React.CSSProperties = {
  color: '#cbd5e1',
  padding: '8px 10px',
  borderBottom: '1px solid #1c2233',
};

const TAG: React.CSSProperties = {
  display: 'inline-block',
  backgroundColor: '#1c2233',
  border: '1px solid #2e3650',
  borderRadius: 5,
  color: '#cbd5e1',
  fontSize: 11.5,
  padding: '2px 7px',
  marginRight: 6,
  marginBottom: 4,
};

const QUALITY_COLOR: Record<string, string> = {
  poor: '#9d9d9d',
  common: '#ffffff',
  uncommon: '#1eff00',
  rare: '#0070dd',
  epic: '#a335ee',
  legendary: '#ff8000',
  artifact: '#e6cc80',
  heirloom: '#00ccff',
};

function iconUrl(icon: string | null): string {
  const file = icon && icon.trim() !== '' ? icon : 'inv_misc_questionmark.jpg';
  return `https://wow.zamimg.com/images/wow/icons/large/${file.toLowerCase()}`;
}

function ItemIcon({ piece }: { piece: GearPiece }) {
  return (
    <a
      href={`https://www.wowhead.com/item=${piece.id}`}
      target="_blank"
      rel="noreferrer"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <img
        src={iconUrl(piece.icon)}
        alt={piece.name ?? `Objeto ${piece.id}`}
        style={{ width: 28, height: 28, borderRadius: 5, border: '1px solid #334155', display: 'block' }}
        onError={e => {
          (e.target as HTMLImageElement).src = iconUrl(null);
        }}
      />
    </a>
  );
}

/**
 * Lista compacta ordenada por uso. `items` resuelve nombre e icono por id
 * cuando la fuente no los trae (el caso de las gemas).
 */
function DistributionList({
  entries,
  max = 3,
  items,
  showIcon = false,
}: {
  entries: Distribution[];
  max?: number;
  items?: ItemIndex;
  showIcon?: boolean;
}) {
  if (entries.length === 0) return <span style={{ color: DIM }}>—</span>;
  const shown = entries.slice(0, max);
  return (
    <>
      {shown.map(d => {
        const resolved = items?.[d.id];
        const label = d.name ?? resolved?.name ?? `#${d.id}`;
        return (
          <a
            key={d.id}
            href={`https://www.wowhead.com/item=${d.id}`}
            target="_blank"
            rel="noreferrer"
            title={`${label} · ${d.count} jugador(es)`}
            style={{
              ...TAG,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              textDecoration: 'none',
            }}
          >
            {showIcon && (
              <img
                src={iconUrl(resolved?.icon ?? null)}
                alt=""
                style={{ width: 18, height: 18, borderRadius: 3, display: 'block' }}
                onError={e => {
                  (e.target as HTMLImageElement).src = iconUrl(null);
                }}
              />
            )}
            <span>{label}</span>
            <span style={{ color: ACCENT }}>{d.pct}%</span>
          </a>
        );
      })}
      {entries.length > max && (
        <span style={{ ...TAG, color: DIM }}>+{entries.length - max}</span>
      )}
    </>
  );
}

/** Chip de una gema engarzada: icono, nombre y enlace a Wowhead. */
function GemChip({ id, items }: { id: number; items: ItemIndex }) {
  const resolved = items[id];
  return (
    <a
      href={`https://www.wowhead.com/item=${id}`}
      target="_blank"
      rel="noreferrer"
      title={resolved?.name ?? `Objeto ${id}`}
      style={{
        ...TAG,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        color: '#c4b5fd',
        textDecoration: 'none',
      }}
    >
      <img
        src={iconUrl(resolved?.icon ?? null)}
        alt=""
        style={{ width: 16, height: 16, borderRadius: 3, display: 'block' }}
        onError={e => {
          (e.target as HTMLImageElement).src = iconUrl(null);
        }}
      />
      <span>{resolved?.name ?? `#${id}`}</span>
    </a>
  );
}

/** Tabla de equipo de una build, para la fila desplegada de cada jugador. */
function GearDetail({ build, items }: { build: CharacterBuild; items: ItemIndex }) {
  const pieces = build.gear.filter(p => p.id > 0);
  if (pieces.length === 0) {
    return <div style={{ color: DIM, fontSize: 12.5, padding: '10px 0' }}>Sin datos de equipo.</div>;
  }

  return (
    <table style={{ ...TABLE, marginTop: 8 }}>
      <thead>
        <tr>
          <th style={TH}>Slot</th>
          <th style={TH}>Objeto</th>
          <th style={{ ...TH, textAlign: 'right' }}>ilvl</th>
          <th style={TH}>Encantamiento</th>
          <th style={TH}>Gemas</th>
        </tr>
      </thead>
      <tbody>
        {pieces.map(p => (
          <tr key={p.slot}>
            <td style={{ ...TD, color: DIM, whiteSpace: 'nowrap' }}>{p.slotName}</td>
            <td style={TD}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ItemIcon piece={p} />
                <a
                  href={`https://www.wowhead.com/item=${p.id}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    color: QUALITY_COLOR[p.quality ?? ''] ?? '#cbd5e1',
                    textDecoration: 'none',
                  }}
                >
                  {p.name ?? `Objeto ${p.id}`}
                </a>
                {p.setID !== null && p.setID > 0 && (
                  <span
                    style={{ ...TAG, marginBottom: 0, color: '#fbbf24', borderColor: '#78350f' }}
                    title={`Pertenece al conjunto ${p.setID}`}
                  >
                    set
                  </span>
                )}
              </div>
            </td>
            <td style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {p.itemLevel ?? '—'}
            </td>
            <td style={TD}>
              {p.permanentEnchant !== null ? (
                <span style={TAG}>#{p.permanentEnchant}</span>
              ) : (
                <span style={{ color: DIM }}>—</span>
              )}
              {p.temporaryEnchant !== null && (
                <span style={{ ...TAG, color: '#86efac' }}>temp #{p.temporaryEnchant}</span>
              )}
            </td>
            <td style={TD}>
              {p.gems.length === 0 ? (
                <span style={{ color: DIM }}>—</span>
              ) : (
                p.gems.map((g, i) => (
                  <GemChip key={`${g.id}-${i}`} id={g.id} items={items} />
                ))
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CharacterAnalysisPanel({
  result,
  startNumber = 1,
}: {
  result: CharacterAnalysisResult;
  /** Primer número de tarjeta; lo decide quien pinta, que sabe qué va encima. */
  startNumber?: number;
}) {
  const [expanded, setExpanded] = useState<number | null>(null);
  const { meta, builds, summary } = result;
  const metricLabel = meta.metric.toUpperCase();

  const enchantableSlots = summary.slots.filter(s => s.enchantable);
  const gemmedSlots = summary.slots.filter(s => s.avgGems > 0);

  // WCL devuelve las gemas solo como id; nombre e icono se resuelven aparte.
  // Se piden todas las del análisis de una vez, incluidas las de las filas que
  // el usuario aún no ha desplegado, para que no parpadeen al abrirlas.
  const gemIds = useMemo(
    () => [
      ...summary.gems.map(g => g.id),
      ...builds.flatMap(b => b.gear.flatMap(p => p.gems.map(g => g.id))),
    ],
    [summary.gems, builds],
  );
  const { items: gemItems } = useItemIndex(gemIds);

  // Los números se reparten aquí y no en el JSX para que el orden sea
  // explícito: las tarjetas intermedias son condicionales y una que no se
  // pinta no debe gastar número.
  const num = cardCounter(startNumber);
  const nHeader = num.take();
  const nStats = num.takeIf(summary.stats.length > 0);
  const nEnchants = num.takeIf(enchantableSlots.length > 0);
  const nGems = num.takeIf(summary.gems.length > 0);
  const nTop = num.take();

  return (
    <div>
      {/* ── Cabecera ─────────────────────────────────────────────────────── */}
      <div style={CARD}>
        <h2 style={H2}>
          <CardNumber n={nHeader} />
          {meta.className} {meta.specName} · {meta.encounterName}
        </h2>
        <p style={SUB}>
          {meta.difficultyName} · parche {meta.patch || 'actual'} ·{' '}
          {meta.region === 'WORLD' ? 'ranking mundial' : meta.region} · top {meta.analyzed} por{' '}
          {metricLabel}
          {meta.withoutStats > 0 && (
            <>
              {' '}
              · <span style={{ color: '#fbbf24' }}>
                {meta.withoutStats} sin estadísticas (no se pudo leer su CombatantInfo; conservan el equipo)
              </span>
            </>
          )}
        </p>

        {summary.itemLevel && (
          <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
            <div>
              <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>ilvl medio</div>
              <div style={{ color: ACCENT, fontSize: 24, fontWeight: 600 }}>
                {summary.itemLevel.avg}
              </div>
              <div style={{ color: DIM, fontSize: 11.5 }}>
                {summary.itemLevel.min}–{summary.itemLevel.max}
              </div>
            </div>
            {summary.setPieces && (
              <div>
                <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
                  piezas de conjunto
                </div>
                <div style={{ color: '#fbbf24', fontSize: 24, fontWeight: 600 }}>
                  {summary.setPieces.avg}
                </div>
                <div
                  style={{ color: DIM, fontSize: 11.5 }}
                  title="WarcraftLogs marca con setID cualquier item set, no solo el tier de banda."
                >
                  media por jugador
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Estadísticas ─────────────────────────────────────────────────── */}
      {summary.stats.length > 0 && (
        <div style={CARD}>
          <h2 style={H2}>
            <CardNumber n={nStats as number} />
            Estadísticas
          </h2>
          <p style={SUB}>
            Rating bruto al empezar el pull, leído del CombatantInfo. La mediana aguanta mejor que
            la media cuando un parse se sale de madre.
          </p>
          <table style={TABLE}>
            <thead>
              <tr>
                <th style={TH}>Estadística</th>
                <th style={{ ...TH, textAlign: 'right' }}>Mín</th>
                <th style={{ ...TH, textAlign: 'right' }}>Mediana</th>
                <th style={{ ...TH, textAlign: 'right' }}>Media</th>
                <th style={{ ...TH, textAlign: 'right' }}>Máx</th>
                <th style={{ ...TH, textAlign: 'right' }}>n</th>
              </tr>
            </thead>
            <tbody>
              {summary.stats.map(s => (
                <tr key={s.key}>
                  <td style={{ ...TD, color: '#e2e8f0' }}>{s.label}</td>
                  {[s.min, s.median, s.avg, s.max].map((v, i) => (
                    <td
                      key={i}
                      style={{
                        ...TD,
                        textAlign: 'right',
                        fontVariantNumeric: 'tabular-nums',
                        color: i === 1 ? ACCENT : '#cbd5e1',
                      }}
                    >
                      {v.toLocaleString()}
                    </td>
                  ))}
                  <td style={{ ...TD, textAlign: 'right', color: DIM }}>{s.sample}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Encantamientos ───────────────────────────────────────────────── */}
      {enchantableSlots.length > 0 && (
        <div style={CARD}>
          <h2 style={H2}>
            <CardNumber n={nEnchants as number} />
            Encantamientos
          </h2>
          <p style={SUB}>
            Qué slots se encantan en este parche se deduce de los propios datos: si nadie del top{' '}
            {meta.analyzed} lleva encantado un slot, no se lista. WarcraftLogs solo devuelve el id
            del encantamiento, no su nombre.
          </p>
          <table style={TABLE}>
            <thead>
              <tr>
                <th style={TH}>Slot</th>
                <th style={TH}>Encantamientos más usados</th>
                <th style={{ ...TH, textAlign: 'right' }}>Sin encantar</th>
              </tr>
            </thead>
            <tbody>
              {enchantableSlots.map(s => (
                <tr key={s.slot}>
                  <td style={{ ...TD, whiteSpace: 'nowrap' }}>{s.slotName}</td>
                  <td style={TD}>
                    <DistributionList entries={s.enchants} />
                  </td>
                  <td
                    style={{
                      ...TD,
                      textAlign: 'right',
                      color: s.missingEnchant > 0 ? '#f87171' : DIM,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {s.missingEnchant}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Gemas ────────────────────────────────────────────────────────── */}
      {summary.gems.length > 0 && (
        <div style={CARD}>
          <h2 style={H2}>
            <CardNumber n={nGems as number} />
            Gemas
          </h2>
          <p style={SUB}>
            Reparto sobre todas las gemas engarzadas del top {meta.analyzed}. Slots que se engarzan:{' '}
            {gemmedSlots.map(s => `${s.slotName} (${s.avgGems})`).join(', ') || '—'}.
          </p>
          <div>
            <DistributionList entries={summary.gems} max={12} items={gemItems} showIcon />
          </div>
        </div>
      )}

      {/* ── Jugadores ────────────────────────────────────────────────────── */}
      <div style={CARD}>
        <h2 style={H2}>
          <CardNumber n={nTop} />
          Top {meta.analyzed}
        </h2>
        <p style={SUB}>Pulsa una fila para ver su equipo pieza a pieza.</p>
        <table style={TABLE}>
          <thead>
            <tr>
              <th style={TH}>#</th>
              <th style={TH}>Jugador</th>
              <th style={TH}>Hermandad</th>
              <th style={{ ...TH, textAlign: 'right' }}>{metricLabel}</th>
              <th style={{ ...TH, textAlign: 'right' }}>ilvl</th>
              <th style={{ ...TH, textAlign: 'right' }}>Crít</th>
              <th style={{ ...TH, textAlign: 'right' }}>Cel</th>
              <th style={{ ...TH, textAlign: 'right' }}>Maes</th>
              <th style={{ ...TH, textAlign: 'right' }}>Vers</th>
              <th style={TH}>Log</th>
            </tr>
          </thead>
          <tbody>
            {builds.map(b => {
              const open = expanded === b.rank;
              return (
                <React.Fragment key={`${b.reportCode}-${b.fightID}-${b.rank}`}>
                  <tr
                    onClick={() => setExpanded(open ? null : b.rank)}
                    style={{ cursor: 'pointer', backgroundColor: open ? '#171d2b' : 'transparent' }}
                  >
                    <td style={{ ...TD, color: DIM }}>{b.rank}</td>
                    <td style={{ ...TD, color: '#e2e8f0' }}>
                      {b.name}
                      <span style={{ color: DIM }}> · {b.server}</span>
                    </td>
                    <td style={{ ...TD, color: DIM }}>{b.guild ?? '—'}</td>
                    <td style={{ ...TD, textAlign: 'right', color: ACCENT, fontVariantNumeric: 'tabular-nums' }}>
                      {b.amount.toLocaleString()}
                    </td>
                    <td style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {b.itemLevel ?? '—'}
                    </td>
                    {[b.stats?.crit, b.stats?.haste, b.stats?.mastery, b.stats?.versatility].map(
                      (v, i) => (
                        <td
                          key={i}
                          style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
                        >
                          {typeof v === 'number' ? v.toLocaleString() : '—'}
                        </td>
                      ),
                    )}
                    <td style={TD}>
                      <a
                        href={`https://www.warcraftlogs.com/reports/${b.reportCode}#fight=${b.fightID}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={e => e.stopPropagation()}
                        style={{ color: DIM, textDecoration: 'none' }}
                      >
                        ver ↗
                      </a>
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={10} style={{ ...TD, backgroundColor: '#0f141f' }}>
                        <GearDetail build={b} items={gemItems} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
