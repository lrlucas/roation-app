import React, { useState } from 'react';
import {
  ARGUS_ARCHETYPES,
  ARGUS_ARCHETYPE_ORDER,
} from '../utils/argusArchetypes';
import type {
  ArgusArchetype,
  ArgusArchetypeSummary,
  ArgusPlayerResult,
} from '../utils/argusArchetypes';
import { WORLD_REGION } from '../api/warcraftlogs';

export interface ArgusTop20Meta {
  encounterName: string;
  difficultyName: string;
  /** 'WORLD' para el ranking mundial, o el código de región. */
  region: string;
  patch: string;
  /** ISO del momento en que se bajaron los parses. */
  fetchedAt?: string | null;
  fromCache?: boolean;
  /** Parses del Top 20 que no se pudieron analizar (log privado, error de API). */
  failed?: number;
}

interface ArgusTop20PanelProps {
  summary: ArgusArchetypeSummary;
  players: ArgusPlayerResult[];
  meta: ArgusTop20Meta;
}

// ── Estilos ───────────────────────────────────────────────────────────────────

const CARD: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: '12px',
  padding: '24px',
  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
  fontFamily: '"Inter", "Segoe UI", Arial, sans-serif',
};

const TH: React.CSSProperties = {
  color: '#64748b',
  fontSize: '11px',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  textAlign: 'right',
  padding: '8px 10px',
  borderBottom: '1px solid #243044',
  whiteSpace: 'nowrap',
};

const TD: React.CSSProperties = {
  color: '#e2e8f0',
  fontSize: '13px',
  textAlign: 'right',
  padding: '9px 10px',
  borderBottom: '1px solid #1c2433',
  fontFamily: "'JetBrains Mono', monospace",
};

const ACCENT = '#a855f7';
const DIM = '#64748b';

function formatDps(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toLocaleString('es-ES');
}

function mmss(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Color de un valor frente a la mediana del grupo. Es lo que da lectura a la
 * tabla cuando todos comparten arquetipo: la diferencia está en el volumen.
 * El 8% de margen evita pintar ruido de redondeo como si fuera una diferencia.
 */
function medianColor(value: number, med: number): string {
  if (!med) return '#f8fafc';
  const diff = (value - med) / med;
  if (diff > 0.08) return '#34d399';
  if (diff < -0.08) return '#f87171';
  return '#f8fafc';
}

function ArchetypeTag({ archetype }: { archetype: ArgusArchetype }) {
  const info = ARGUS_ARCHETYPES[archetype];
  return (
    <span
      title={info.description}
      style={{
        display: 'inline-block',
        padding: '3px 9px',
        borderRadius: '999px',
        fontSize: '11px',
        fontWeight: 700,
        color: info.color,
        backgroundColor: `${info.color}1f`,
        border: `1px solid ${info.color}55`,
        whiteSpace: 'nowrap',
        fontFamily: '"Inter", "Segoe UI", Arial, sans-serif',
      }}
    >
      {info.label}
    </span>
  );
}

/** Barra apilada con el reparto de arquetipos. */
function ArchetypeBar({ summary }: { summary: ArgusArchetypeSummary }) {
  if (summary.total === 0) return null;
  const present = ARGUS_ARCHETYPE_ORDER.filter(k => summary.counts[k] > 0);
  return (
    <div style={{ display: 'flex', height: '14px', borderRadius: '7px', overflow: 'hidden', marginTop: '16px', border: '1px solid #243044' }}>
      {present.map(key => {
        const info = ARGUS_ARCHETYPES[key];
        const pct = (summary.counts[key] / summary.total) * 100;
        return (
          <div
            key={key}
            title={`${info.label}: ${summary.counts[key]} de ${summary.total}`}
            style={{ width: `${pct}%`, backgroundColor: info.color, opacity: 0.85 }}
          />
        );
      })}
    </div>
  );
}

/**
 * Conteos «X de N» por comportamiento. No son excluyentes, así que van aparte
 * de los arquetipos: responden directamente a «cuántos invocaron perros».
 */
function BehaviorCounts({ summary }: { summary: ArgusArchetypeSummary }) {
  const n = summary.withApex;
  if (n === 0) return null;

  const rows: { label: string; value: number; always?: number; color: string }[] = [
    { label: 'Invocan Dreadstalkers', value: summary.behaviors.dreadstalkers, always: summary.behaviors.dreadstalkersAlways, color: '#34d399' },
    { label: 'Implosionan', value: summary.behaviors.implosion, always: summary.behaviors.implosionAlways, color: '#fb923c' },
    { label: 'Alinean el Tyrant', value: summary.behaviors.tyrantAligned, always: summary.behaviors.tyrantAlignedAlways, color: '#e5cc80' },
    { label: "Solo HoG + Demonbolt", value: summary.behaviors.pureHog, color: '#38bdf8' },
  ];

  return (
    <div style={{ marginTop: '20px' }}>
      <div style={{ color: '#cbd5e1', fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
        Qué hacen dentro de la ventana
      </div>
      <div style={{ color: '#94a3b8', fontSize: '11px', marginBottom: '12px', lineHeight: 1.5 }}>
        Sobre los {n} warlocks con la Apex. No son categorías excluyentes: «en todas» cuenta a quien lo hace en cada una
        de sus ventanas, no solo en alguna.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
        {rows.map(r => (
          <div
            key={r.label}
            style={{
              flex: '1 1 190px',
              backgroundColor: '#0d1117',
              border: '1px solid #243044',
              borderRadius: '10px',
              padding: '13px 15px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
              <span style={{ color: r.color, fontSize: '24px', fontWeight: 800, fontFamily: "'JetBrains Mono', monospace", lineHeight: 1 }}>
                {r.value}
              </span>
              <span style={{ color: DIM, fontSize: '12px' }}>de {n}</span>
            </div>
            <div style={{ color: '#e2e8f0', fontSize: '12px', fontWeight: 600, marginTop: '7px' }}>{r.label}</div>
            {r.always !== undefined && (
              <div style={{ color: DIM, fontSize: '11px', marginTop: '3px' }}>
                {r.always} de {n} en todas sus ventanas
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub?: React.ReactNode; color?: string }) {
  return (
    <div style={{ flex: '1 1 140px', backgroundColor: '#0d1117', border: '1px solid #243044', borderRadius: '10px', padding: '14px 16px' }}>
      <div style={{ color: DIM, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>{label}</div>
      <div style={{ color: color || '#f8fafc', fontSize: '22px', fontWeight: 800, marginTop: '6px', lineHeight: 1.1, fontFamily: "'JetBrains Mono', monospace" }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', marginTop: '4px', color: DIM }}>{sub}</div>}
    </div>
  );
}

// ── Componente ────────────────────────────────────────────────────────────────

export default function ArgusTop20Panel({ summary, players, meta }: ArgusTop20PanelProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const regionLabel = meta.region === WORLD_REGION ? 'Mundial' : meta.region;
  const apexAll = summary.total > 0 && summary.withApex === summary.total;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Resumen */}
      <div style={CARD}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ color: '#f8fafc', fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ color: ACCENT }}>◆</span>
              Qué hace el Top {summary.total} dentro de Dominion of Argus
            </h3>
            <div style={{ color: '#94a3b8', fontSize: '12px', marginTop: '6px', lineHeight: 1.6 }}>
              {meta.encounterName} · {meta.difficultyName} · {regionLabel} · parche {meta.patch}
              {meta.fromCache && <span style={{ color: DIM }}> · desde caché</span>}
            </div>
          </div>
          {meta.fetchedAt && (
            <div style={{ color: DIM, fontSize: '11px', textAlign: 'right' }}>
              Parses bajados el{' '}
              {new Date(meta.fetchedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
            </div>
          )}
        </div>

        {/* Contador de la Apex */}
        <div
          style={{
            marginTop: '18px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: apexAll ? 'rgba(52,211,153,0.08)' : 'rgba(251,191,36,0.08)',
            border: `1px solid ${apexAll ? 'rgba(52,211,153,0.35)' : 'rgba(251,191,36,0.35)'}`,
            color: apexAll ? '#34d399' : '#fbbf24',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          {summary.withApex} de {summary.total} warlocks tienen el talento Apex Dominion of Argus
          <span style={{ color: DIM, fontWeight: 400 }}>
            {' '}— se detecta por la presencia del buff en el log, no por el árbol de talentos.
          </span>
        </div>

        {/* Conteos por comportamiento */}
        <BehaviorCounts summary={summary} />

        {/* Reparto por arquetipo */}
        <div style={{ color: '#cbd5e1', fontSize: '13px', fontWeight: 700, marginTop: '26px' }}>
          Reparto por arquetipo
        </div>
        <ArchetypeBar summary={summary} />
        {summary.degenerate && (
          <div
            style={{
              marginTop: '12px',
              padding: '12px 15px',
              borderRadius: '10px',
              backgroundColor: 'rgba(56,189,248,0.07)',
              border: '1px solid rgba(56,189,248,0.3)',
              color: '#94a3b8',
              fontSize: '12px',
              lineHeight: 1.6,
            }}
          >
            <strong style={{ color: '#38bdf8' }}>Los {summary.total} caen en el mismo arquetipo.</strong> A este nivel la
            ventana se juega igual: el repertorio de hechizos no distingue a nadie, lo que varía es la{' '}
            <strong style={{ color: '#cbd5e1' }}>intensidad</strong>. Mira la tabla de abajo, donde cada valor se compara
            contra la mediana del grupo.
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '14px' }}>
          {ARGUS_ARCHETYPE_ORDER.filter(k => summary.counts[k] > 0).map(key => {
            const info = ARGUS_ARCHETYPES[key];
            return (
              <div
                key={key}
                style={{
                  flex: '1 1 200px',
                  backgroundColor: '#0d1117',
                  border: `1px solid ${info.color}44`,
                  borderRadius: '10px',
                  padding: '14px 16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                  <span style={{ color: info.color, fontSize: '26px', fontWeight: 800, fontFamily: "'JetBrains Mono', monospace", lineHeight: 1 }}>
                    {summary.counts[key]}
                  </span>
                  <span style={{ color: DIM, fontSize: '12px' }}>de {summary.total}</span>
                </div>
                <div style={{ color: info.color, fontSize: '13px', fontWeight: 700, marginTop: '8px' }}>{info.label}</div>
                <div style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px', lineHeight: 1.5 }}>{info.description}</div>
              </div>
            );
          })}
        </div>

        {/* Promedios por ventana */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '20px' }}>
          <Kpi label="Ventanas" value={String(summary.totalWindows)} sub="analizadas en total" color={ACCENT} />
          <Kpi label="Hand of Gul'dan" value={summary.avgPerWindow.handOfGuldan.toFixed(2)} sub="por ventana" />
          <Kpi label="Dreadstalkers" value={summary.avgPerWindow.callDreadstalkers.toFixed(2)} sub="por ventana" />
          <Kpi label="Implosion" value={summary.avgPerWindow.implosion.toFixed(2)} sub="por ventana" />
          <Kpi label="Demonbolt" value={summary.avgPerWindow.demonbolt.toFixed(2)} sub="por ventana" />
          <Kpi label="Demonios" value={summary.avgPerWindow.demons.toFixed(2)} sub="invocados por ventana" />
        </div>

        {!!meta.failed && meta.failed > 0 && (
          <div style={{ color: '#fbbf24', fontSize: '12px', marginTop: '16px' }}>
            {meta.failed} {meta.failed === 1 ? 'parse del Top 20 no se pudo analizar' : 'parses del Top 20 no se pudieron analizar'}{' '}
            (log privado o error de la API). Los agregados se calculan solo sobre los {summary.total} que sí.
          </div>
        )}
      </div>

      {/* Tabla jugador a jugador */}
      <div style={CARD}>
        <h3 style={{ color: '#f8fafc', fontSize: '15px', margin: 0, marginBottom: '4px' }}>Los {summary.total} parses</h3>
        <div style={{ color: '#94a3b8', fontSize: '12px', marginBottom: '16px' }}>
          Los valores son promedios <strong style={{ color: '#cbd5e1' }}>por ventana</strong>, coloreados según se queden por encima (verde) o por debajo (rojo) de la mediana del grupo. Haz clic en una fila para ver
          sus ventanas una a una: el arquetipo se decide sobre el total, así que un «Mixto» puede ser alguien que implosiona
          en una ventana y saca perros en otra.
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '900px' }}>
            <thead>
              <tr>
                <th style={{ ...TH, textAlign: 'left' }}>#</th>
                <th style={{ ...TH, textAlign: 'left' }}>Jugador</th>
                <th style={{ ...TH, textAlign: 'left' }}>Arquetipo</th>
                <th style={TH}>DPS</th>
                <th style={TH}>ilvl</th>
                <th style={TH}>Dur.</th>
                <th style={{ ...TH, color: ACCENT }}>Vent.</th>
                <th style={TH}>HoG</th>
                <th style={TH}>Perros</th>
                <th style={TH}>Impl.</th>
                <th style={TH}>Demonbolt</th>
                <th style={TH}>Demonios</th>
              </tr>
            </thead>
            <tbody>
              {players.map(p => {
                const key = `${p.reportCode}-${p.fightID}-${p.name}`;
                const isOpen = expanded.has(key);
                return (
                  <React.Fragment key={key}>
                    <tr
                      onClick={() => toggle(key)}
                      style={{ cursor: 'pointer', backgroundColor: isOpen ? 'rgba(168,85,247,0.06)' : 'transparent' }}
                    >
                      <td style={{ ...TD, textAlign: 'left', color: DIM }}>{p.rank}</td>
                      <td style={{ ...TD, textAlign: 'left', fontFamily: '"Inter", "Segoe UI", Arial, sans-serif' }}>
                        <span style={{ color: '#8788EE', fontWeight: 600 }}>{p.name}</span>
                        <span style={{ color: DIM, fontSize: '11px' }}> · {p.realm}</span>
                      </td>
                      <td style={{ ...TD, textAlign: 'left' }}><ArchetypeTag archetype={p.archetype} /></td>
                      <td style={TD}>{formatDps(p.amount)}</td>
                      <td style={{ ...TD, color: DIM }}>{p.ilvl || '—'}</td>
                      <td style={{ ...TD, color: DIM }}>{mmss(p.durationMs)}</td>
                      <td style={{ ...TD, color: ACCENT, fontWeight: 700 }}>{p.windows.length}</td>
                      <td style={{ ...TD, fontWeight: 700, color: medianColor(p.perWindow.handOfGuldan, summary.medianPerWindow.handOfGuldan) }}>
                        {p.perWindow.handOfGuldan.toFixed(1)}
                      </td>
                      <td style={{ ...TD, color: medianColor(p.perWindow.callDreadstalkers, summary.medianPerWindow.callDreadstalkers) }}>
                        {p.perWindow.callDreadstalkers.toFixed(1)}
                      </td>
                      <td style={{ ...TD, color: medianColor(p.perWindow.implosion, summary.medianPerWindow.implosion) }}>
                        {p.perWindow.implosion.toFixed(1)}
                      </td>
                      <td style={{ ...TD, color: medianColor(p.perWindow.demonbolt, summary.medianPerWindow.demonbolt) }}>
                        {p.perWindow.demonbolt.toFixed(1)}
                      </td>
                      <td style={{ ...TD, color: medianColor(p.perWindow.demons, summary.medianPerWindow.demons) }}>
                        {p.perWindow.demons.toFixed(1)}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={12} style={{ padding: '0 10px 16px', borderBottom: '1px solid #1c2433', backgroundColor: 'rgba(168,85,247,0.04)' }}>
                          {p.windows.length === 0 ? (
                            <div style={{ color: '#94a3b8', fontSize: '12px', padding: '12px 0' }}>
                              Este log no registra ninguna ventana de Dominion of Argus.
                            </div>
                          ) : (
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                              <thead>
                                <tr>
                                  <th style={{ ...TH, textAlign: 'left', borderBottom: '1px solid #1c2433' }}>Ventana</th>
                                  <th style={{ ...TH, textAlign: 'left', borderBottom: '1px solid #1c2433' }}>Inicio</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Dur.</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>HoG</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Perros</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Impl.</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Demonbolt</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Shadow/Infernal</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Tyrant</th>
                                  <th style={{ ...TH, borderBottom: '1px solid #1c2433' }}>Demonios</th>
                                </tr>
                              </thead>
                              <tbody>
                                {p.windows.map(w => (
                                  <tr key={w.index}>
                                    <td style={{ ...TD, textAlign: 'left', color: DIM, borderBottom: 'none' }}>#{w.index}</td>
                                    <td style={{ ...TD, textAlign: 'left', borderBottom: 'none' }}>{mmss(w.startOffsetMs)}</td>
                                    <td style={{ ...TD, borderBottom: 'none', color: w.truncated ? '#fbbf24' : '#94a3b8' }}>
                                      {(w.durationMs / 1000).toFixed(1)}s{w.truncated ? '*' : ''}
                                    </td>
                                    <td style={{ ...TD, borderBottom: 'none', fontWeight: 700 }}>{w.handOfGuldan}</td>
                                    <td style={{ ...TD, borderBottom: 'none' }}>{w.callDreadstalkers}</td>
                                    <td style={{ ...TD, borderBottom: 'none' }}>{w.implosion}</td>
                                    <td style={{ ...TD, borderBottom: 'none' }}>{w.demonbolt}</td>
                                    <td style={{ ...TD, borderBottom: 'none', color: DIM }}>{w.shadowBolt} / {w.infernalBolt}</td>
                                    <td style={{ ...TD, borderBottom: 'none', color: DIM }}>{w.tyrant}</td>
                                    <td style={{ ...TD, borderBottom: 'none' }}>{w.demons.total}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <div style={{ marginTop: '10px' }}>
                            <a
                              href={`https://www.warcraftlogs.com/reports/${p.reportCode}#fight=${p.fightID}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#38bdf8', fontSize: '11px', textDecoration: 'none' }}
                            >
                              Abrir el log en WarcraftLogs →
                            </a>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {/* Mediana del grupo: la referencia contra la que se colorea cada fila. */}
              <tr>
                <td style={{ ...TD, textAlign: 'left', color: DIM, borderBottom: 'none', fontWeight: 700 }} colSpan={6}>
                  Mediana del grupo
                </td>
                <td style={{ ...TD, borderBottom: 'none', color: DIM }}>—</td>
                <td style={{ ...TD, borderBottom: 'none', color: '#cbd5e1', fontWeight: 700 }}>{summary.medianPerWindow.handOfGuldan.toFixed(1)}</td>
                <td style={{ ...TD, borderBottom: 'none', color: '#cbd5e1' }}>{summary.medianPerWindow.callDreadstalkers.toFixed(1)}</td>
                <td style={{ ...TD, borderBottom: 'none', color: '#cbd5e1' }}>{summary.medianPerWindow.implosion.toFixed(1)}</td>
                <td style={{ ...TD, borderBottom: 'none', color: '#cbd5e1' }}>{summary.medianPerWindow.demonbolt.toFixed(1)}</td>
                <td style={{ ...TD, borderBottom: 'none', color: '#cbd5e1' }}>{summary.medianPerWindow.demons.toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={{ color: '#475569', fontSize: '11px', marginTop: '14px', lineHeight: 1.7 }}>
          {players.some(p => p.windows.some(w => w.truncated)) && (
            <div>* Ventana cortada por el inicio o el final de la pelea; sus conteos no son comparables con el resto.</div>
          )}
          <div>
            «Demonios» cuenta invocaciones dentro de la ventana (Wild Imps, Dreadstalkers, demonios de héroe y los propios de
            Argus); el Demonic Tyrant no cuenta como demonio. El DPS y el ilvl vienen de la entrada del ranking de WCL.
          </div>
        </div>
      </div>
    </div>
  );
}
