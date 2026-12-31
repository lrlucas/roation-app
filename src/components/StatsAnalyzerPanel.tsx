import { useState } from 'react';
import FiltersPanel from './FiltersPanel';
import { getRankings, fetchPlayerStats } from '../api/warcraftlogs';
import type { PlayerSnapshot, PlayerStats, RankingMetric } from '../api/warcraftlogs';
import type { Consumable } from '../data/consumables';
import { ItemImage } from './ItemChip';
import { WOW_CLASSES } from '../data/wowData';
import type { FilterState, RankingEntry } from '../types/warcraftlogs';

const TOP_N = 20;
// Peticiones en paralelo (una por jugador) sin saturar la API.
const CONCURRENCY = 4;

interface PlayerRow {
  player: RankingEntry;
  stats: PlayerSnapshot | null;
  error?: string;
}

interface SearchInfo {
  title: string;
  subtitle: string;
  classColor: string;
  metric: RankingMetric;
}

type SecondaryKey = 'crit' | 'haste' | 'mastery' | 'versatility';
type StatKey = SecondaryKey | 'stamina' | 'leech' | 'avoidance' | 'speed';

const SECONDARIES: { key: SecondaryKey; label: string; color: string }[] = [
  { key: 'crit',        label: 'Crit',        color: '#f87171' },
  { key: 'haste',       label: 'Haste',       color: '#fbbf24' },
  { key: 'mastery',     label: 'Mastery',     color: '#a78bfa' },
  { key: 'versatility', label: 'Versatility', color: '#34d399' },
];

const TERTIARIES: { key: StatKey; label: string }[] = [
  { key: 'leech',     label: 'Leech' },
  { key: 'avoidance', label: 'Avoidance' },
  { key: 'speed',     label: 'Speed' },
];

// ── Styles ──────────────────────────────────────────────────────────────────

const CARD: React.CSSProperties = {
  backgroundColor: '#131720',
  border: '1px solid #2a2f3e',
  borderRadius: 8,
  padding: '20px 24px',
};

const TH: React.CSSProperties = {
  textAlign: 'right',
  color: '#6b7280',
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
  padding: '8px 10px',
  borderBottom: '1px solid #2a2f3e',
  whiteSpace: 'nowrap',
};

const TD: React.CSSProperties = {
  color: '#e2e8f0',
  fontSize: 13,
  padding: '8px 10px',
  borderBottom: '1px solid #1c2233',
};

const NUM: React.CSSProperties = { ...TD, textAlign: 'right', fontFamily: 'monospace' };

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatAmount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(0);
}

const formatRating = (n: number) => Math.round(n).toLocaleString('en-US');

const secondaryTotal = (s: PlayerStats) =>
  SECONDARIES.reduce((sum, { key }) => sum + s[key], 0);

function averageStats(all: PlayerStats[]): PlayerStats {
  const avg = (pick: (s: PlayerStats) => number) =>
    all.reduce((sum, s) => sum + pick(s), 0) / all.length;
  const withIlvl = all.filter(s => s.ilvl != null);
  return {
    ilvl: withIlvl.length ? withIlvl.reduce((sum, s) => sum + s.ilvl!, 0) / withIlvl.length : null,
    primary: { name: all[0].primary.name, value: avg(s => s.primary.value) },
    stamina:     avg(s => s.stamina),
    crit:        avg(s => s.crit),
    haste:       avg(s => s.haste),
    mastery:     avg(s => s.mastery),
    versatility: avg(s => s.versatility),
    leech:       avg(s => s.leech),
    avoidance:   avg(s => s.avoidance),
    speed:       avg(s => s.speed),
  };
}

/** Celdas de stats: las comparten la fila de promedio y la de cada jugador. */
function StatCells({ stats }: { stats: PlayerStats }) {
  const total = secondaryTotal(stats);
  return (
    <>
      <td style={NUM}>{stats.ilvl != null ? stats.ilvl.toFixed(1) : '—'}</td>
      <td style={NUM}>{formatRating(stats.primary.value)}</td>
      <td style={{ ...NUM, color: '#94a3b8' }}>{formatRating(stats.stamina)}</td>
      {SECONDARIES.map(({ key, color }) => (
        <td key={key} style={{ ...NUM, color }}>
          {formatRating(stats[key])}
          <div style={{ color: '#6b7280', fontSize: 11 }}>
            {total > 0 ? `${((stats[key] / total) * 100).toFixed(0)}%` : '—'}
          </div>
        </td>
      ))}
      {TERTIARIES.map(({ key }) => (
        <td key={key} style={{ ...NUM, color: '#94a3b8' }}>{formatRating(stats[key])}</td>
      ))}
    </>
  );
}

/**
 * Icono de un frasco o poción, con interrogante si no está mapeado. El nombre lo
 * muestra la ventana de Wowhead al pasar por el icono; `detail`, el número.
 */
function ConsumableIcon({ item, count, detail }: { item: Consumable; count?: number; detail?: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <a
        href={`https://www.wowhead.com/${item.itemId ? `item=${item.itemId}` : `spell=${item.id}`}`}
        target="_blank"
        rel="noreferrer"
      >
        <ItemImage icon={item.icon} size={24} alt={item.name} />
      </a>
      {count !== undefined && (
        <span title={detail} style={{ color: '#cbd5e1', fontFamily: 'monospace', fontSize: 12 }}>×{count}</span>
      )}
    </span>
  );
}

const ICONS: React.CSSProperties = { display: 'flex', gap: 8, justifyContent: 'flex-end' };

/** Celdas de consumibles de un jugador: su frasco y cuántas pociones usó. */
function ConsumableCells({ stats }: { stats: PlayerSnapshot }) {
  return (
    <>
      <td style={NUM}>
        <div style={ICONS}>{stats.flask ? <ConsumableIcon item={stats.flask} /> : '—'}</div>
      </td>
      <td style={NUM}>
        <div style={ICONS}>
          {stats.potions.length === 0 && '—'}
          {stats.potions.map(p => (
            <ConsumableIcon
              key={p.id}
              item={p}
              count={p.count}
              detail={p.prepull > 0 ? `${p.prepull} antes del pull` : undefined}
            />
          ))}
        </div>
      </td>
    </>
  );
}

/** Cuántos jugadores usaron cada consumible, del más usado al menos. */
function ConsumableSummary({ perPlayer }: { perPlayer: Consumable[][] }) {
  const totals = new Map<number, { item: Consumable; players: number }>();
  for (const item of perPlayer.flat()) {
    const entry = totals.get(item.id) ?? { item, players: 0 };
    entry.players++;
    totals.set(item.id, entry);
  }
  return (
    <td style={NUM}>
      <div style={ICONS}>
        {[...totals.values()].sort((a, b) => b.players - a.players).map(({ item, players }) => (
          <ConsumableIcon
            key={item.id}
            item={item}
            count={players}
            detail={`${players} de ${perPlayer.length} jugadores`}
          />
        ))}
      </div>
    </td>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function StatsAnalyzerPanel() {
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<SearchInfo | null>(null);
  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [loadedCount, setLoadedCount] = useState(0);

  const loadStats = async (players: RankingEntry[]): Promise<PlayerRow[]> => {
    const out: PlayerRow[] = players.map(player => ({ player, stats: null }));
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < players.length) {
        const i = next++;
        try {
          out[i].stats = await fetchPlayerStats(players[i]);
        } catch (err) {
          out[i].error = err instanceof Error ? err.message : 'Error desconocido';
        }
        setLoadedCount(++done);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    return out;
  };

  const handleSearch = async (filters: FilterState, encounterName: string, difficultyName: string) => {
    if (!filters.encounterId || !filters.difficulty) return;
    const cls = WOW_CLASSES.find(c => c.slug === filters.className);
    const spec = cls?.specs.find(s => s.slug === filters.specName);
    const metric: RankingMetric = spec?.role === 'healer' ? 'hps' : 'dps';

    setSearching(true);
    setError(null);
    setInfo(null);
    setRows([]);
    setLoadedCount(0);

    try {
      const data = await getRankings({
        encounterId: filters.encounterId,
        difficulty:  filters.difficulty,
        className:   filters.className,
        specName:    filters.specName,
        region:      filters.region,
        serverSlug:  filters.realm
          ? filters.realm.toLowerCase().replace(/'/g, '').replace(/\s/g, '-')
          : undefined,
        partition:   filters.partitionId,
        metric,
        includeCombatantInfo: true,
      });
      const players = (data.rankings ?? []).slice(0, TOP_N).map((p, i) => ({ ...p, rank: i + 1 }));

      setRows(players.map(player => ({ player, stats: null })));
      setInfo({
        title: `Stats — Top ${TOP_N} ${spec?.name ?? filters.specName} ${cls?.name ?? filters.className} · ${encounterName}`,
        subtitle: [difficultyName, filters.realm || filters.region, `Patch ${filters.patch}`].join(' · '),
        classColor: cls?.color ?? '#e2e8f0',
        metric,
      });
      setRows(await loadStats(players));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setSearching(false);
    }
  };

  const loaded = rows.flatMap(r => (r.stats ? [r.stats] : []));
  const average = loaded.length ? averageStats(loaded) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <FiltersPanel onSearch={handleSearch} searching={searching} />

      {error && (
        <div style={{
          backgroundColor: '#2d1b1b',
          border: '1px solid #7f2020',
          borderRadius: 6,
          color: '#f87171',
          padding: '12px 16px',
          fontSize: 13,
          whiteSpace: 'pre-wrap',
        }}>
          {error}
        </div>
      )}

      {searching && (
        <div style={{ ...CARD, textAlign: 'center', color: '#94a3b8', fontSize: 14, padding: 32 }}>
          {info
            ? `Cargando stats… ${loadedCount}/${rows.length} jugadores`
            : 'Buscando rankings en WarcraftLogs…'}
        </div>
      )}

      {info && !searching && !error && (
        <div style={CARD}>
          <h2 style={{ color: '#e2e8f0', margin: '0 0 4px 0', fontSize: 18 }}>{info.title}</h2>
          <p style={{ color: '#6b7280', fontSize: 12, margin: '0 0 4px 0' }}>{info.subtitle}</p>
          <p style={{ color: '#6b7280', fontSize: 12, margin: '0 0 16px 0' }}>
            Valores en rating al empezar el combate, con los buffs activos en ese momento.
            El % es cuánto pesa cada stat dentro del total de secundarias, no el % que muestra el juego.
            En la fila de promedio, el número junto a cada flask o poción es cuántos jugadores lo usaron;
            en cada jugador, cuántas veces usó esa poción (incluida la de antes del pull).
          </p>

          {rows.length === 0 ? (
            <div style={{ color: '#94a3b8', fontSize: 14 }}>No se encontraron parses para este filtro.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...TH, textAlign: 'left' }}>#</th>
                    <th style={{ ...TH, textAlign: 'left' }}>Jugador</th>
                    <th style={TH}>{info.metric.toUpperCase()}</th>
                    <th style={TH}>ilvl</th>
                    <th style={TH}>{average?.primary.name ?? 'Principal'}</th>
                    <th style={TH}>Stamina</th>
                    {SECONDARIES.map(s => <th key={s.key} style={TH}>{s.label}</th>)}
                    {TERTIARIES.map(s => <th key={s.key} style={TH}>{s.label}</th>)}
                    <th style={TH}>Flask</th>
                    <th style={TH}>Pociones</th>
                    <th style={TH}>Log</th>
                  </tr>
                </thead>
                <tbody>
                  {average && (
                    <tr style={{ backgroundColor: '#1c2233', fontWeight: 600 }}>
                      <td style={TD} />
                      <td style={TD}>
                        Promedio
                        {loaded.length < rows.length && (
                          <div style={{ color: '#6b7280', fontSize: 11, fontWeight: 400 }}>
                            {loaded.length} de {rows.length} jugadores
                          </div>
                        )}
                      </td>
                      <td style={NUM}>
                        {formatAmount(rows.reduce((sum, r) => sum + (r.stats ? r.player.amount : 0), 0) / loaded.length)}
                      </td>
                      <StatCells stats={average} />
                      <ConsumableSummary perPlayer={loaded.map(s => (s.flask ? [s.flask] : []))} />
                      <ConsumableSummary perPlayer={loaded.map(s => s.potions)} />
                      <td style={TD} />
                    </tr>
                  )}
                  {rows.map(({ player: p, stats, error: rowError }) => (
                    <tr key={p.rank}>
                      <td style={{ ...TD, color: '#6b7280' }}>{p.rank}</td>
                      <td style={{ ...TD, color: info.classColor, fontWeight: 600 }}>
                        {p.hidden ? 'Anónimo' : p.name}
                        {p.server && (
                          <div style={{ color: '#6b7280', fontSize: 11, fontWeight: 400 }}>
                            {p.server.name} ({p.server.region})
                          </div>
                        )}
                      </td>
                      <td style={NUM}>{formatAmount(p.amount)}</td>
                      {stats
                        ? <><StatCells stats={stats} /><ConsumableCells stats={stats} /></>
                        : (
                          <td colSpan={5 + SECONDARIES.length + TERTIARIES.length} style={{ ...TD, color: '#f87171' }}>
                            {rowError ?? 'Sin datos'}
                          </td>
                        )}
                      <td style={{ ...TD, textAlign: 'right' }}>
                        <a
                          href={`https://www.warcraftlogs.com/reports/${p.report.code}#fight=${p.report.fightID}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: '#38bdf8', fontSize: 12 }}
                        >
                          WCL
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
