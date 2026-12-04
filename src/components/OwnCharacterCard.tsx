/**
 * Tarjeta del personaje propio: la build sacada del log que pega el usuario,
 * con el mismo modelo (`CharacterBuild`) y la misma tabla de equipo que el
 * Top 20, para que sean comparables de un vistazo.
 */
import React from 'react';
import { GearDetail } from './CharacterAnalysisPanel';
import type { CharacterBuild } from '../utils/characterBuild';

const ACCENT = '#38bdf8';
const DIM = '#64748b';

const CARD: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: 12,
  padding: 24,
  marginBottom: 20,
};

const STAT: React.CSSProperties = {
  minWidth: 92,
};

const STAT_LABEL: React.CSSProperties = {
  color: DIM,
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const STAT_VALUE: React.CSSProperties = {
  color: '#e2e8f0',
  fontSize: 19,
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
};

interface Props {
  build: CharacterBuild;
  /** Clase y spec tal y como las reportó el pull, para la cabecera. */
  className: string;
  specName: string;
  /** Cuántas piezas se quedaron sin nombre por no estar en el Top 20. */
  unnamedPieces: number;
}

export default function OwnCharacterCard({
  build,
  className,
  specName,
  unnamedPieces,
}: Props) {
  const stats: { label: string; value: number | null | undefined }[] = [
    { label: 'ilvl', value: build.itemLevel },
    { label: build.stats?.primary?.kind === 'intellect'
        ? 'Intelecto'
        : build.stats?.primary?.kind === 'agility'
          ? 'Agilidad'
          : 'Fuerza',
      value: build.stats?.primary?.value },
    { label: 'Crítico', value: build.stats?.crit },
    { label: 'Celeridad', value: build.stats?.haste },
    { label: 'Maestría', value: build.stats?.mastery },
    { label: 'Versatilidad', value: build.stats?.versatility },
  ];

  return (
    <div style={{ ...CARD, borderColor: '#2563eb' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 4,
        }}
      >
        <span style={{ ...STAT_LABEL, color: ACCENT }}>tu personaje</span>
        <h2 style={{ color: '#e2e8f0', fontSize: 16, fontWeight: 600, margin: 0 }}>
          {build.name}
          {build.server && <span style={{ color: DIM }}> · {build.server}</span>}
        </h2>
        <span style={{ color: DIM, fontSize: 12.5 }}>
          {className} {specName}
        </span>
      </div>

      <p style={{ color: DIM, fontSize: 12.5, margin: '0 0 18px' }}>
        Del pull{' '}
        <a
          href={`https://www.warcraftlogs.com/reports/${build.reportCode}#fight=${build.fightID}`}
          target="_blank"
          rel="noreferrer"
          style={{ color: DIM }}
        >
          {build.reportCode} #{build.fightID} ↗
        </a>
        {build.durationSec > 0 && ` · ${Math.floor(build.durationSec / 60)}:${String(build.durationSec % 60).padStart(2, '0')}`}
        {unnamedPieces > 0 && (
          <>
            {' '}· <span style={{ color: '#fbbf24' }}>
              {unnamedPieces} pieza(s) sin nombre: WarcraftLogs no devuelve el nombre de los objetos
              en un log suelto, solo el id, y esas no las lleva nadie del Top 20. El enlace a
              Wowhead sí funciona.
            </span>
          </>
        )}
      </p>

      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 20 }}>
        {stats.map(s => (
          <div key={s.label} style={STAT}>
            <div style={STAT_LABEL}>{s.label}</div>
            <div style={STAT_VALUE}>
              {typeof s.value === 'number' ? s.value.toLocaleString() : '—'}
            </div>
          </div>
        ))}
      </div>

      {build.stats === null && (
        <p style={{ color: '#fbbf24', fontSize: 12.5, margin: '0 0 12px' }}>
          Este pull no trae estadísticas en el CombatantInfo; solo se puede ver el equipo.
        </p>
      )}

      <GearDetail build={build} />
    </div>
  );
}
