/**
 * Comparación de las estadísticas del personaje propio contra el Top N.
 * Solo pinta: todo el cálculo está en `utils/statComparison`.
 */
import React from 'react';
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

export default function StatComparisonPanel({
  result,
  ownName,
}: {
  result: StatComparisonResult;
  ownName: string;
}) {
  const { itemLevel, stats, shares, outOfRange, skewedShares } = result;
  const core = stats.filter(s => s.secondary || s.key === 'primary');
  const rest = stats.filter(s => !s.secondary && s.key !== 'primary');

  const ilvlBelow = itemLevel?.position === 'below';

  return (
    <div style={{ ...CARD, borderColor: '#2563eb' }}>
      <h2 style={H2}>{ownName} frente al Top {result.sample}</h2>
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
          </tr>
        </thead>
        <tbody>
          {[...core, ...rest].map(c => (
            <tr key={c.key}>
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
            </tr>
          ))}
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
