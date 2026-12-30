/**
 * Comparación de las estadísticas del personaje propio contra el Top N.
 * Solo pinta: todo el cálculo está en `utils/statComparison`.
 */
import React, { useMemo, useState } from 'react';
import type { CharacterBuild } from '../utils/characterBuild';
import { adviseForStat } from '../utils/statSourceAdvisor';
import type { StatAdvice, StatSource } from '../utils/statSourceAdvisor';
import type { SecondaryKey } from '../utils/statComparison';
import { useItemIndex } from '../hooks/useItemIndex';
import { ItemChip } from './ItemChip';
import { CardNumber } from './CardNumber';
import type { ItemIndex } from '../hooks/useItemIndex';
import type {
  StatComparisonResult,
  StatComparison,
  ShareComparison,
} from '../utils/statComparison';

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
};

const SUB: React.CSSProperties = {
  color: DIM,
  fontSize: 12.5,
  margin: '0 0 18px',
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
  padding: '9px 10px',
  borderBottom: '1px solid #1c2233',
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
};

function positionColor(c: StatComparison): string {
  if (c.own === null) return DIM;
  if (c.position !== 'within') return BAD;
  return c.outstanding ? WARN : OK;
}

function positionText(c: StatComparison): string {
  if (c.own === null) return 'sin dato';
  if (c.position === 'below') return `por debajo del mínimo (${c.top.min.toLocaleString()})`;
  if (c.position === 'above') return `por encima del máximo (${c.top.max.toLocaleString()})`;
  if (c.outstanding) return `dentro del rango, pero en un extremo (p${c.percentile})`;
  return `dentro del rango (p${c.percentile})`;
}

/** Barra que sitúa el valor propio dentro del [mín, máx] del grupo. */
function RangeBar({ c }: { c: StatComparison }) {
  const span = c.top.max - c.top.min;
  const pos = (v: number) => (span > 0 ? ((v - c.top.min) / span) * 100 : 50);
  const iqrLeft = Math.max(0, pos(c.top.p25));
  const iqrWidth = Math.max(1, pos(c.top.p75) - iqrLeft);
  const ownPos = c.own === null ? null : Math.min(100, Math.max(0, pos(c.own)));
  const outside = c.position !== 'within';

  return (
    <div style={{ position: 'relative', height: 16, minWidth: 130 }}>
      {/* rango completo */}
      <div
        style={{
          position: 'absolute', top: 7, left: 0, right: 0, height: 2,
          backgroundColor: '#2a2f3e',
        }}
      />
      {/* rango intercuartílico: donde está la mitad central del grupo */}
      <div
        style={{
          position: 'absolute', top: 5, left: `${iqrLeft}%`, width: `${iqrWidth}%`,
          height: 6, backgroundColor: '#334155', borderRadius: 3,
        }}
      />
      {/* mediana */}
      <div
        style={{
          position: 'absolute', top: 3, left: `${pos(c.top.median)}%`,
          width: 2, height: 10, backgroundColor: '#64748b',
        }}
      />
      {/* el personaje */}
      {ownPos !== null && (
        <div
          title={outside ? 'Fuera del rango del grupo' : undefined}
          style={{
            position: 'absolute', top: 1, left: `calc(${ownPos}% - 5px)`,
            width: 10, height: 14, borderRadius: 3,
            backgroundColor: positionColor(c),
            border: outside ? '1px solid #fff' : 'none',
          }}
        />
      )}
    </div>
  );
}

function ShareRow({ s }: { s: ShareComparison }) {
  const skewed = s.diffPts !== null && Math.abs(s.diffPts) >= 5;
  return (
    <tr>
      <td style={{ ...TD, textAlign: 'left', color: '#e2e8f0' }}>{s.label}</td>
      <td style={{ ...TD, color: s.ownPct === null ? DIM : '#e2e8f0' }}>
        {s.ownPct === null ? '—' : `${s.ownPct}%`}
      </td>
      <td style={TD}>{s.topMedianPct}%</td>
      <td style={{ ...TD, color: skewed ? WARN : DIM }}>
        {s.diffPts === null ? '—' : `${s.diffPts > 0 ? '+' : ''}${s.diffPts} pts`}
      </td>
    </tr>
  );
}

const BTN: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid #334155',
  borderRadius: 6,
  padding: '4px 9px',
  fontSize: 11.5,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const PILL: React.CSSProperties = {
  display: 'inline-block',
  padding: '1px 7px',
  borderRadius: 999,
  fontSize: 10.5,
  letterSpacing: '0.03em',
  textTransform: 'uppercase',
};

/** Las gemas y los encantamientos se cambian en una tarde; el equipo no. */
const KIND_ORDER: StatSource['kind'][] = ['gem', 'enchant', 'gear'];

const KIND_TITLE: Record<StatSource['kind'], string> = {
  gem: 'Gemas',
  enchant: 'Encantamientos',
  gear: 'Piezas de equipo',
};

const KIND_HINT: Record<StatSource['kind'], string> = {
  gem: 'Lo más barato de cambiar y donde más se nota el reparto.',
  enchant: 'Barato también, y suele ser lo que se olvida.',
  gear: 'Lo caro: depende de lo que te caiga.',
};

/** Qué llevas tú ahora en ese hueco, en una línea. */
function currentLabel(s: StatSource, items: ItemIndex): string {
  if (s.kind === 'gem') return `llevas ${s.ownCount}`;
  if (s.kind === 'enchant') {
    return s.currentId === null ? 'ahora: sin encantar' : `ahora: #${s.currentId}`;
  }
  if (s.currentId === null) return 'ahora: slot vacío';
  // El nombre puede no venir del ranking (nadie del grupo lleva esa pieza);
  // en ese caso lo resuelve la API y, si tampoco, se cae al id.
  const name = s.currentName ?? items[s.currentId]?.name ?? `#${s.currentId}`;
  return `ahora: ${name}`;
}

function SourceRow({ s, items }: { s: StatSource; items: ItemIndex }) {
  const measured = s.liftPts !== null;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 10,
        flexWrap: 'wrap',
        padding: '8px 0',
        borderBottom: '1px solid #1c2233',
        fontSize: 12.5,
      }}
    >
      <div style={{ minWidth: 104, color: DIM, fontSize: 11.5 }}>
        {s.slotName ?? 'Engarces'}
      </div>

      <div style={{ minWidth: 230, display: 'flex', alignItems: 'center', gap: 8 }}>
        {s.kind === 'enchant' ? (
          <span style={{ color: '#e2e8f0' }}>Encantamiento #{s.suggestedId}</span>
        ) : (
          <ItemChip
            id={s.suggestedId}
            name={s.suggestedName}
            items={items}
            size={18}
            color="#e2e8f0"
          />
        )}
      </div>

      <div style={{ color: DIM, minWidth: 150 }}>
        {s.kind === 'gem'
          ? `${currentLabel(s, items)}, el grupo ${s.topCount} de mediana`
          : currentLabel(s, items)}
      </div>

      <div style={{ color: DIM, minWidth: 110 }}>
        {s.users}/{s.groupWith + s.groupWithout} ({s.usersPct}%)
      </div>

      {measured ? (
        <div style={{ color: OK, fontWeight: 600, minWidth: 150 }}>
          {s.liftPts! > 0 ? '+' : ''}
          {s.liftPts} pts
          <span style={{ color: DIM, fontWeight: 400 }}>
            {' '}
            ≈ {s.liftRating! > 0 ? '+' : ''}
            {s.liftRating!.toLocaleString()} rating
          </span>
        </div>
      ) : (
        <div style={{ minWidth: 150 }}>
          <span style={{ ...PILL, backgroundColor: '#1e293b', color: '#94a3b8' }}>
            solo consenso
          </span>
        </div>
      )}

      {s.sideEffects.length > 0 && (
        <div style={{ color: WARN, fontSize: 11.5 }}>
          a cambio:{' '}
          {s.sideEffects
            .map(e => `${e.liftPts > 0 ? '+' : ''}${e.liftPts} ${e.label.toLowerCase()}`)
            .join(', ')}
        </div>
      )}
    </div>
  );
}

/**
 * Resultado de la revisión de una secundaria: el hueco hasta la mediana y qué
 * del equipo del grupo lo movería.
 */
function AdvicePanel({ advice }: { advice: StatAdvice }) {
  // Nombre e icono de lo que se sugiere. Los encantamientos no son objetos, así
  // que `gameData.item` no los resuelve y se quedan en el id.
  const ids = useMemo(
    () =>
      advice.sources
        .filter(s => s.kind !== 'enchant')
        .flatMap(s => (s.kind === 'gear' && s.currentId !== null ? [s.suggestedId, s.currentId] : [s.suggestedId])),
    [advice],
  );
  const { items } = useItemIndex(ids);

  const grouped = KIND_ORDER.map(kind => ({
    kind,
    list: advice.sources.filter(s => s.kind === kind),
  })).filter(g => g.list.length > 0);

  const weak = advice.coveragePct < 30;

  return (
    <div
      style={{
        backgroundColor: '#0f141f',
        borderLeft: `3px solid ${ACCENT}`,
        padding: '16px 18px',
        margin: '2px 0 10px',
      }}
    >
      <div style={{ color: '#e2e8f0', fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>
        Qué del Top {advice.sample} movería tu {advice.label.toLowerCase()}
      </div>

      <p style={{ ...SUB, margin: '0 0 14px' }}>
        {advice.onTarget ? (
          <>
            Tu reparto de {advice.label.toLowerCase()} ya está en la mediana del grupo, así que no
            hay nada que arreglar aquí. Abajo, lo que lo movería de todas formas.
          </>
        ) : (
          <>
            Hasta la mediana del grupo te{' '}
            {advice.gapPts > 0 ? 'faltan' : 'sobran'}{' '}
            <strong style={{ color: '#e2e8f0' }}>{Math.abs(advice.gapPts)} puntos</strong> de
            reparto, unos{' '}
            <strong style={{ color: '#e2e8f0' }}>
              {Math.abs(advice.gapRating).toLocaleString()}
            </strong>{' '}
            de rating con tu equipo actual.
          </>
        )}
        <br />
        WarcraftLogs no publica las stats de cada objeto, así que esto no sale de una tabla: se
        deduce comparando a los que llevan cada cosa con los que no. Es correlación dentro de este
        grupo de {advice.sample}, no el presupuesto real de la pieza.
      </p>

      {advice.sources.length === 0 ? (
        <div style={{ color: DIM, fontSize: 12.5 }}>
          Nada del equipo del grupo explica la diferencia: o no hay bastantes que coincidan en una
          misma pieza como para medir, o la diferencia no viene del equipo sino del ilvl.
        </div>
      ) : (
        <>
          {!advice.onTarget && (
            <div
              style={{
                fontSize: 12.5,
                color: weak ? WARN : OK,
                marginBottom: 12,
              }}
            >
              {weak
                ? `Lo medible solo cubre un ${advice.coveragePct}% del hueco. El resto probablemente es ilvl, o piezas que nadie más del grupo lleva.`
                : `Aplicando lo mejor de cada hueco cubrirías alrededor del ${advice.coveragePct}% de lo que te ${advice.gapPts > 0 ? 'falta' : 'sobra'}.`}
            </div>
          )}

          {grouped.map(g => (
            <div key={g.kind} style={{ marginBottom: 14 }}>
              <div style={{ color: ACCENT, fontSize: 11.5, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                {KIND_TITLE[g.kind]}
              </div>
              <div style={{ color: DIM, fontSize: 11.5, marginBottom: 2 }}>{KIND_HINT[g.kind]}</div>
              {g.list.map(s => (
                <SourceRow key={s.id} s={s} items={items} />
              ))}
            </div>
          ))}

          <div style={{ color: DIM, fontSize: 11.5, lineHeight: 1.6 }}>
            «pts» son puntos del reparto de secundarias; el rating es esa misma diferencia aplicada
            a tu total actual, que un cambio de equipo reparte, no aumenta. «Solo consenso» quiere
            decir que casi todo el grupo coincide y no queda con quién contrastar: se avisa porque
            ser la excepción importa, pero la ganancia no se puede estimar.
          </div>
        </>
      )}
    </div>
  );
}

export default function StatComparisonPanel({
  result,
  ownName,
  own,
  top,
  cardNumber,
}: {
  result: StatComparisonResult;
  ownName: string;
  own: CharacterBuild;
  top: CharacterBuild[];
  /** Posición de esta tarjeta en la pantalla. */
  cardNumber: number;
}) {
  const { itemLevel, stats, shares, outOfRange, skewedShares } = result;

  /**
   * Qué fila tiene abierta la revisión de equipo. Se calcula solo la abierta:
   * la atribución recorre los 18 slots y todas las gemas del grupo por cada
   * secundaria, y no tiene sentido pagarlo por las cuatro si solo se mira una.
   */
  const [openStat, setOpenStat] = useState<SecondaryKey | null>(null);
  const advice = useMemo(
    () => (openStat ? adviseForStat(own, top, openStat) : null),
    [openStat, own, top],
  );

  const ilvlBelow = itemLevel?.position === 'below';

  return (
    <div style={{ ...CARD, borderColor: '#2563eb' }}>
      <h2 style={H2}>
        <CardNumber n={cardNumber} />
        {ownName} frente al Top {result.sample}
      </h2>
      <p style={SUB}>
        Comparación contra los {result.sample} parses del ranking que traen estadísticas. La
        referencia sale solo de ese grupo: no se asume ninguna prioridad de spec.
        {result.selfExcluded && ' Tu propio parse estaba en el ranking y se ha excluido de la referencia para no compararte contigo mismo.'}
      </p>

      {/* ── Veredicto ───────────────────────────────────────────────────── */}
      <div
        style={{
          backgroundColor: '#0f141f',
          border: `1px solid ${outOfRange.length === 0 ? '#1e4536' : '#78350f'}`,
          borderRadius: 8,
          padding: '14px 16px',
          marginBottom: 20,
          fontSize: 13.5,
          lineHeight: 1.6,
          color: '#cbd5e1',
        }}
      >
        {outOfRange.length === 0 ? (
          <>
            <strong style={{ color: OK }}>Todas tus estadísticas caen dentro del rango</strong> del
            Top {result.sample}. No hay ninguna que se salga por arriba ni por abajo.
          </>
        ) : (
          <>
            <strong style={{ color: WARN }}>
              {outOfRange.length} estadística{outOfRange.length > 1 ? 's' : ''} se sale
              {outOfRange.length > 1 ? 'n' : ''} de lo normal del grupo:
            </strong>{' '}
            {outOfRange
              .map(c => `${c.label} (${positionText(c)})`)
              .join(', ')}
            .
          </>
        )}
        {ilvlBelow && itemLevel && (
          <div style={{ marginTop: 10, color: WARN }}>
            Ojo al leerlo: tu ilvl ({itemLevel.own}) está por debajo del mínimo del grupo (
            {itemLevel.top.min}). Con menos ilvl hay menos rating que repartir, así que quedar bajo
            en valores absolutos es esperable. Para saber si <em>priorizas</em> bien, mira el
            reparto de más abajo, que no depende del ilvl.
          </div>
        )}
        {skewedShares.length > 0 && (
          <div style={{ marginTop: 10 }}>
            En reparto te desvías ≥5 puntos en:{' '}
            {skewedShares
              .map(s => `${s.label} (${s.diffPts! > 0 ? '+' : ''}${s.diffPts} pts)`)
              .join(', ')}
            .
          </div>
        )}
      </div>

      {/* ── ilvl ────────────────────────────────────────────────────────── */}
      {itemLevel && (
        <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', marginBottom: 22 }}>
          <div>
            <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>tu ilvl</div>
            <div
              style={{
                color: itemLevel.position === 'within' ? ACCENT : BAD,
                fontSize: 24,
                fontWeight: 600,
              }}
            >
              {itemLevel.own ?? '—'}
            </div>
          </div>
          <div>
            <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>
              top {result.sample}
            </div>
            <div style={{ color: '#e2e8f0', fontSize: 24, fontWeight: 600 }}>
              {itemLevel.top.median}
            </div>
            <div style={{ color: DIM, fontSize: 11.5 }}>
              {itemLevel.top.min}–{itemLevel.top.max}
            </div>
          </div>
          {itemLevel.diff !== null && (
            <div>
              <div style={{ color: DIM, fontSize: 11, textTransform: 'uppercase' }}>diferencia</div>
              <div
                style={{
                  color: itemLevel.diff < 0 ? BAD : OK,
                  fontSize: 24,
                  fontWeight: 600,
                }}
              >
                {itemLevel.diff > 0 ? '+' : ''}
                {itemLevel.diff}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Valores absolutos ───────────────────────────────────────────── */}
      <h3 style={{ ...H2, fontSize: 14, marginTop: 4 }}>Valores</h3>
      <p style={SUB}>
        Rating bruto. La barra sitúa tu valor dentro del [mín, máx] del grupo; la zona gruesa es
        donde está la mitad central (p25–p75) y la marca fina, la mediana.
      </p>
      <table style={{ ...TABLE, marginBottom: 26 }}>
        <thead>
          <tr>
            <th style={{ ...TH, textAlign: 'left' }}>Estadística</th>
            <th style={TH}>Tú</th>
            <th style={TH}>Mediana</th>
            <th style={TH}>Rango</th>
            <th style={{ ...TH, textAlign: 'center' }}>Posición</th>
            <th style={TH}>Dif.</th>
            <th style={{ ...TH, textAlign: 'left' }}>Lectura</th>
            <th style={{ ...TH, textAlign: 'center' }}>Equipo</th>
          </tr>
        </thead>
        <tbody>
          {stats.map(c => {
            const secondaryKey = c.secondary ? (c.key as SecondaryKey) : null;
            const open = secondaryKey !== null && openStat === secondaryKey;
            return (
              <React.Fragment key={c.key}>
                <tr>
                  <td style={{ ...TD, textAlign: 'left', color: '#e2e8f0' }}>{c.label}</td>
                  <td style={{ ...TD, color: positionColor(c), fontWeight: 600 }}>
                    {c.own === null ? '—' : c.own.toLocaleString()}
                  </td>
                  <td style={TD}>{c.top.median.toLocaleString()}</td>
                  <td style={{ ...TD, color: DIM, fontSize: 12 }}>
                    {c.top.min.toLocaleString()}–{c.top.max.toLocaleString()}
                  </td>
                  <td style={{ ...TD, width: 150 }}>
                    <RangeBar c={c} />
                  </td>
                  <td style={{ ...TD, color: c.diff === null ? DIM : c.diff < 0 ? BAD : OK }}>
                    {c.diff === null
                      ? '—'
                      : `${c.diff > 0 ? '+' : ''}${c.diff.toLocaleString()}${
                          c.diffPct !== null ? ` (${c.diffPct > 0 ? '+' : ''}${c.diffPct}%)` : ''
                        }`}
                  </td>
                  <td style={{ ...TD, textAlign: 'left', color: positionColor(c), fontSize: 12 }}>
                    {positionText(c)}
                  </td>
                  <td style={{ ...TD, textAlign: 'center' }}>
                    {secondaryKey === null ? (
                      <span style={{ color: DIM }}>—</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setOpenStat(open ? null : secondaryKey)}
                        title={`Revisar qué equipo del Top ${result.sample} podría acercar tu ${c.label.toLowerCase()} a la mediana del grupo`}
                        style={{
                          ...BTN,
                          borderColor: open ? ACCENT : '#334155',
                          color: open ? ACCENT : '#94a3b8',
                        }}
                      >
                        {open ? 'Ocultar' : 'Revisar equipo'}
                      </button>
                    )}
                  </td>
                </tr>
                {open && advice && (
                  <tr>
                    <td colSpan={8} style={{ padding: 0, borderBottom: '1px solid #1c2233' }}>
                      <AdvicePanel advice={advice} />
                    </td>
                  </tr>
                )}
                {open && !advice && (
                  <tr>
                    <td colSpan={8} style={{ ...TD, textAlign: 'left', color: DIM }}>
                      No hay datos suficientes del Top {result.sample} para atribuir esta
                      estadística a ninguna pieza.
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>

      {/* ── Reparto ─────────────────────────────────────────────────────── */}
      <h3 style={{ ...H2, fontSize: 14 }}>Reparto de secundarias</h3>
      <p style={SUB}>
        Qué porcentaje del total de secundarias se lleva cada una. Esto apenas depende del ilvl, así
        que es lo que dice si priorizas como ellos aunque tengas peor equipo.
      </p>
      <table style={TABLE}>
        <thead>
          <tr>
            <th style={{ ...TH, textAlign: 'left' }}>Secundaria</th>
            <th style={TH}>Tú</th>
            <th style={TH}>Top {result.sample} (mediana)</th>
            <th style={TH}>Diferencia</th>
          </tr>
        </thead>
        <tbody>
          {shares.map(s => (
            <ShareRow key={s.key} s={s} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
