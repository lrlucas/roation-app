/**
 * WarcraftLogs API v2 Client (GraphQL)
 *
 * Auth: ver wclAuth.ts (login de cada visitante; credenciales propias solo en desarrollo).
 *
 * Documentación: https://www.warcraftlogs.com/v2-api-docs/warcraft/
 */

import type { Expansion, Zone, RankingEntry, RankingsData } from '../types/warcraftlogs';
import { API_URL, getAccessToken, logout } from './wclAuth';
import { POTIONS, countPotions, findFlask, unknownPotionIds } from '../data/consumables';
import type { Consumable, UsedPotion } from '../data/consumables';
import { SPELL_IDS, COMMANDER_OF_THE_DEAD_BUFF } from '../utils/unholyDkAnalyzerUtils';

// ── Generic GraphQL executor ─────────────────────────────────────────────────
async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken();

  const resp = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization:  `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  // La ruta es fija: WCL responde 401 a un token sin permiso y 404 a uno inválido.
  if (resp.status === 401 || resp.status === 404) {
    logout();
    throw new Error('WarcraftLogs ya no acepta la sesión. Vuelve a entrar.');
  }
  if (!resp.ok) {
    throw new Error(`GraphQL HTTP error (${resp.status})`);
  }

  const result = await resp.json();

  if (result.errors?.length) {
    throw new Error(result.errors.map((e: { message: string }) => e.message).join('\n'));
  }

  return result.data as T;
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function getExpansions(): Promise<Expansion[]> {
  const data = await gql<{ worldData: { expansions: Expansion[] } }>(`
    query GetExpansions {
      worldData {
        expansions {
          id
          name
        }
      }
    }
  `);
  return data.worldData.expansions;
}

export async function getZones(expansionId: number): Promise<Zone[]> {
  const data = await gql<{ worldData: { expansion: { zones: Zone[] } } }>(`
    query GetZones($expansionId: Int!) {
      worldData {
        expansion(id: $expansionId) {
          zones {
            id
            name
            difficulties {
              id
              name
            }
            encounters {
              id
              name
            }
            partitions {
              id
              name
              compactName
              default
            }
          }
        }
      }
    }
  `, { expansionId });
  return data.worldData.expansion.zones;
}

/** Métrica de ranking de WCL. `dps` para specs de daño, `hps` para healers. */
export type RankingMetric = 'dps' | 'hps';

/** Valor de `region` que pide el ranking MUNDIAL (sin filtrar por región).
 *  WCL devuelve el top global cuando la query omite `serverRegion`. */
export const WORLD_REGION = 'WORLD';

/** True si la región pedida es el mundial (o no se especificó ninguna). */
export function isWorldRegion(region?: string | null): boolean {
  return !region || region === WORLD_REGION;
}

export interface GetRankingsParams {
  encounterId: number;
  difficulty:  number;
  className:   string;
  specName:    string;
  /** Región de los rankings (US, EU, …). `WORLD`, null o vacío → ranking mundial. */
  region?:     string | null;
  serverSlug?: string;
  page?:       number;
  /** WCL partition id (per patch). Resolved dynamically from the zone's
   *  partitions; omit to use WCL's default (latest) partition. */
  partition?:  number | null;
  /** Métrica por la que rankear. Omitir → WCL usa `dps` (comportamiento previo).
   *  ⚠️ Nunca enviar `null` explícito: la API responde 500. */
  metric?:     RankingMetric | null;
  /** Incluye talents/gear de cada parse (necesario para filtrar por hero talent). */
  includeCombatantInfo?: boolean;
}

export async function getRankings(params: GetRankingsParams): Promise<RankingsData> {
  // characterRankings devuelve un JSON dinámico — lo casteamos manualmente
  const data = await gql<{
    worldData: { encounter: { characterRankings: unknown } }
  }>(`
    query GetRankings(
      $encounterId: Int!
      $difficulty:  Int!
      $className:   String!
      $specName:    String!
      $serverRegion: String
      $serverSlug:  String
      $page:        Int
      $partition:   Int
      $metric:      CharacterRankingMetricType
      $includeCombatantInfo: Boolean
    ) {
      worldData {
        encounter(id: $encounterId) {
          characterRankings(
            difficulty:   $difficulty
            className:    $className
            specName:     $specName
            serverRegion: $serverRegion
            serverSlug:   $serverSlug
            page:         $page
            partition:    $partition
            metric:       $metric
            includeCombatantInfo: $includeCombatantInfo
          )
        }
      }
    }
  `, {
    encounterId:  params.encounterId,
    difficulty:   params.difficulty,
    className:    params.className,
    specName:     params.specName,
    serverRegion: isWorldRegion(params.region) ? undefined : params.region,
    serverSlug:   params.serverSlug || null,
    page:         params.page ?? 1,
    // Pass the partition id straight through; null/undefined → WCL default (latest patch).
    partition:    params.partition ?? undefined,
    // `undefined` omite la variable del JSON y WCL cae a su default (`dps`).
    // Enviar `null` explícito hace que la API devuelva un error 500.
    metric:       params.metric ?? undefined,
    includeCombatantInfo: params.includeCombatantInfo ?? false,
  });

  return data.worldData.encounter.characterRankings as RankingsData;
}

export interface GetEventsParams {
  code: string;
  fightID: number;
  startTime: number;
  endTime: number;
  sourceID?: number;
}

export interface WCLAbility {
  gameID: number;
  name: string;
  icon: string;
}

export interface ReportEventsResponse {
  events: import('../types/warcraftlogs').WCLEvent[];
  abilities: WCLAbility[];
  actors: { id: number; name: string; type: string; subType: string; icon?: string }[];
  fightStartTime: number;
  composition?: any[];
}

export async function getReportEvents(params: GetEventsParams): Promise<ReportEventsResponse> {
  const query = `
    query GetEvents($code: String!, $fightID: Int!, $sourceID: Int) {
      reportData {
        report(code: $code) {
          fights(fightIDs: [$fightID]) {
            startTime
          }
          masterData {
            actors {
              id
              name
              type
              subType
              icon
            }
          }
          table(
            fightIDs: [$fightID]
            dataType: Casts
            sourceID: $sourceID
            viewBy: Ability
          )
          enemyTable: table(
            fightIDs: [$fightID]
            dataType: Casts
            hostilityType: Enemies
            viewBy: Ability
          )
          summaryTable: table(
            fightIDs: [$fightID]
            dataType: Summary
          )
          events(
            fightIDs: [$fightID]
            dataType: Casts
            sourceID: $sourceID
            limit: 10000
          ) {
            data
          }
          enemyEvents: events(
            fightIDs: [$fightID]
            dataType: Casts
            hostilityType: Enemies
            limit: 10000
          ) {
            data
          }
        }
      }
    }
  `;

  const data = await gql<any>(query, {
    code: params.code,
    fightID: params.fightID,
    sourceID: params.sourceID,
  });

  // Extraemos las abilities del summary table de Warcraft Logs
  const tableEntries = data.reportData?.report?.table?.data?.entries || [];
  const enemyTableEntries = data.reportData?.report?.enemyTable?.data?.entries || [];
  
  const abilitiesMap: WCLAbility[] = [...tableEntries, ...enemyTableEntries].map((e: any) => ({
    gameID: e.guid,
    name: e.name || `Spell ${e.guid}`,
    icon: e.abilityIcon?.replace('.jpg', '') || 'inv_misc_questionmark'
  }));

  // Warcraft Logs v2 JSON format for events returns { data: [...] } inside the GraphQL data field
  const rawEventsData = data.reportData?.report?.events?.data;
  const eventsArray = Array.isArray(rawEventsData) ? rawEventsData : (rawEventsData?.data || []);
  
  const rawEnemyEventsData = data.reportData?.report?.enemyEvents?.data;
  const enemyEventsArray = Array.isArray(rawEnemyEventsData) ? rawEnemyEventsData : (rawEnemyEventsData?.data || []);

  return {
    events: [...eventsArray, ...enemyEventsArray],
    abilities: abilitiesMap,
    actors: data.reportData?.report?.masterData?.actors || [],
    fightStartTime: data.reportData?.report?.fights?.[0]?.startTime || 0,
    composition: data.reportData?.report?.summaryTable?.data?.composition || [],
  };
}

// ── Daño evitable (estilo Wipefest) ───────────────────────────────────────────

export interface AvoidablePlayerAgg {
  name: string;
  className: string;
  hits: number;
  totalDamage: number;
  totalOverkill: number;
  totalAbsorbed: number;
  /** Pulls distintos (globalmente) donde la mecánica golpeó al jugador. */
  pullsHit: number;
  /** Desglose por gameID de habilidad. */
  perAbility: Record<number, { hits: number; damage: number; overkill: number; absorbed: number }>;
  /**
   * Muertes del jugador causadas por cada habilidad evitable (killingAbilityGameID).
   * Cada entrada apunta a un pull concreto, para enlazar al death recap de WCL.
   */
  deathsByAbility: Record<number, { code: string; fightID: number }[]>;
}

export interface AvoidableDamageResult {
  /** Jugadores agregados, ya ordenados desc por totalDamage. */
  players: AvoidablePlayerAgg[];
  /** Pulls del jefe encontrados en todos los reportes. */
  totalPulls: number;
  reportsAnalyzed: number;
  /** Reportes que fallaron o no contenían el jefe (no abortan el resto). */
  errors: string[];
}

export interface GetAvoidableDamageParams {
  reportCodes: string[];
  encounterId: number;
  difficulty: number;
  abilityIds: number[];
  onProgress?: (done: number, total: number) => void;
}

/**
 * Agrega el daño evitable (habilidades curadas) de un jefe a lo largo de TODOS
 * los pulls presentes en varios reportes, produciendo un único ranking por
 * jugador. Se agrega por NOMBRE de jugador, ya que los IDs de actor son
 * por-reporte mientras el nombre es estable entre reportes.
 */
export async function getAvoidableDamage(
  params: GetAvoidableDamageParams,
): Promise<AvoidableDamageResult> {
  const { reportCodes, encounterId, difficulty, abilityIds, onProgress } = params;

  const byName = new Map<string, AvoidablePlayerAgg>();
  // Pull = reportCode#fightId, para contar pulls distintos a nivel global.
  const globalPullsSeen = new Set<string>();
  const playerPulls = new Map<string, Set<string>>();
  const errors: string[] = [];
  let totalPulls = 0;
  let reportsAnalyzed = 0;

  const abilityFilter = `ability.id in (${abilityIds.join(', ')})`;

  for (let i = 0; i < reportCodes.length; i++) {
    const code = reportCodes[i];
    try {
      // 1) Fights del jefe + actores del reporte.
      const meta = await gql<any>(
        `query GetReportMeta($code: String!) {
          reportData {
            report(code: $code) {
              fights(killType: Encounters) { id name difficulty kill encounterID }
              masterData { actors { id name type subType } }
            }
          }
        }`,
        { code },
      );

      const report = meta.reportData?.report;
      const fights: any[] = report?.fights || [];
      const bossFights = fights.filter(
        f => f.encounterID === encounterId && f.difficulty === difficulty,
      );

      if (bossFights.length === 0) {
        errors.push(`${code}: sin pulls del jefe seleccionado.`);
        onProgress?.(i + 1, reportCodes.length);
        continue;
      }

      const fightIds: number[] = bossFights.map(f => f.id);
      bossFights.forEach(f => globalPullsSeen.add(`${code}#${f.id}`));
      totalPulls += bossFights.length;
      reportsAnalyzed++;

      // targetID → { name, className } (solo jugadores).
      const actorById = new Map<number, { name: string; className: string }>();
      (report?.masterData?.actors || [])
        .filter((a: any) => a.type === 'Player')
        .forEach((a: any) => actorById.set(a.id, { name: a.name, className: a.subType || '' }));

      const getOrCreateAgg = (name: string, className: string): AvoidablePlayerAgg => {
        let agg = byName.get(name);
        if (!agg) {
          agg = {
            name,
            className,
            hits: 0,
            totalDamage: 0,
            totalOverkill: 0,
            totalAbsorbed: 0,
            pullsHit: 0,
            perAbility: {},
            deathsByAbility: {},
          };
          byName.set(name, agg);
          playerPulls.set(name, new Set());
        }
        if (!agg.className && className) agg.className = className;
        return agg;
      };

      // 2) Eventos DamageTaken filtrados server-side por las habilidades curadas,
      //    para TODOS los pulls del jefe en este reporte de una sola query.
      let pageStart: number | null = null;
      const events: any[] = [];
      for (let page = 0; page < 50; page++) {
        const startArg: string = pageStart != null ? `, startTime: ${pageStart}` : '';
        const data: any = await gql<any>(
          `query GetAvoidableEvents($code: String!) {
            reportData {
              report(code: $code) {
                events(
                  fightIDs: [${fightIds.join(', ')}]
                  dataType: DamageTaken
                  filterExpression: ${JSON.stringify(abilityFilter)}
                  limit: 10000${startArg}
                ) { data nextPageTimestamp }
              }
            }
          }`,
          { code },
        );
        const ev: any = data.reportData?.report?.events;
        const pageData = Array.isArray(ev?.data) ? ev.data : (ev?.data?.data || []);
        events.push(...pageData);
        pageStart = ev?.nextPageTimestamp ?? null;
        if (pageStart == null) break;
      }

      // 3) Agregar daño por nombre de jugador.
      for (const e of events) {
        const actor = actorById.get(e.targetID);
        if (!actor) continue; // ignorar pets / NPCs aliados
        const amount = e.amount || 0;
        const overkill = e.overkill || 0;
        const absorbed = e.absorbed || 0;
        const abilityId = e.abilityGameID;

        const agg = getOrCreateAgg(actor.name, actor.className);
        agg.hits++;
        agg.totalDamage += amount;
        agg.totalOverkill += overkill;
        agg.totalAbsorbed += absorbed;
        playerPulls.get(actor.name)!.add(`${code}#${e.fight}`);

        const pa = agg.perAbility[abilityId] || { hits: 0, damage: 0, overkill: 0, absorbed: 0 };
        pa.hits++;
        pa.damage += amount;
        pa.overkill += overkill;
        pa.absorbed += absorbed;
        agg.perAbility[abilityId] = pa;
      }

      // 4) Muertes causadas por las habilidades evitables (para enlazar al recap).
      //    Las muertes son pocas (1 por jugador/pull máx), no requieren paginar.
      const deathsData: any = await gql<any>(
        `query GetAvoidableDeaths($code: String!) {
          reportData {
            report(code: $code) {
              events(fightIDs: [${fightIds.join(', ')}], dataType: Deaths, limit: 1000) { data }
            }
          }
        }`,
        { code },
      );
      const deathEvents: any[] = deathsData.reportData?.report?.events?.data || [];
      const abilitySet = new Set(abilityIds);
      for (const d of deathEvents) {
        if (d.type !== 'death') continue;
        const killAbility = d.killingAbilityGameID;
        if (!abilitySet.has(killAbility)) continue;
        const actor = actorById.get(d.targetID);
        if (!actor) continue;
        const agg = getOrCreateAgg(actor.name, actor.className);
        const list = agg.deathsByAbility[killAbility] || [];
        list.push({ code, fightID: d.fight });
        agg.deathsByAbility[killAbility] = list;
      }
    } catch (err) {
      errors.push(`${code}: ${err instanceof Error ? err.message : 'error desconocido'}`);
    } finally {
      onProgress?.(i + 1, reportCodes.length);
    }
  }

  const players = Array.from(byName.values());
  players.forEach(p => { p.pullsHit = playerPulls.get(p.name)?.size || 0; });
  players.sort((a, b) => b.totalDamage - a.totalDamage);

  return { players, totalPulls, reportsAnalyzed, errors };
}

// ── Recap de Progreso Mítico ───────────────────────────────────────────────────

/** Un pull crudo tal como llega del recap, con timestamps absolutos resueltos. */
export interface RecapRawFight {
  reportCode: string;
  fightId: number;
  encounterID: number;
  name: string;
  kill: boolean;
  fightPercentage: number | null;
  bossPercentage: number | null;
  lastPhase: number | null;
  /** Timestamp Unix absoluto en ms (report.startTime + fight.startTime). */
  startTimeAbs: number;
  endTimeAbs: number;
}

export interface FetchTierReportsParams {
  /** Mi userID de WCL — los reports están subidos en mi cuenta personal, NO en la guild. */
  userID: number;
  /** zoneID del tier (raid). */
  zoneID: number;
  /** Dificultad WCL: 5 = Mítico (default), 4 = Heroico, 3 = Normal, 1 = LFR. */
  difficulty?: number;
  /** Ignora la caché de localStorage y vuelve a pedir todo. */
  forceRefresh?: boolean;
  onProgress?: (page: number, lastPage: number) => void;
}

const RECAP_CACHE_PREFIX = 'wcl-recap-v1';
const RECAP_CACHE_TTL_MS = 60 * 60 * 1000; // 1h: el histórico no cambia, solo el report abierto.

function recapCacheKey(p: FetchTierReportsParams): string {
  return `${RECAP_CACHE_PREFIX}:${p.userID}:${p.zoneID}:${p.difficulty ?? 5}`;
}

function readRecapCache(key: string): RecapRawFight[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; fights: RecapRawFight[] };
    if (Date.now() - parsed.ts > RECAP_CACHE_TTL_MS) return null;
    return parsed.fights;
  } catch {
    return null;
  }
}

function writeRecapCache(key: string, fights: RecapRawFight[]): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), fights }));
  } catch {
    // localStorage lleno / no disponible → seguimos sin caché.
  }
}

/**
 * Trae TODOS los reports de un tier subidos por un usuario (paginando completo)
 * y devuelve la lista plana de fights míticos con timestamps absolutos resueltos.
 *
 * IMPORTANTE: usa `reports(userID:)` — NO `guildID:` — porque el progreso está
 * subido en una cuenta personal en modo público. Solo pide los campos necesarios
 * para respetar el rate limit por puntos. Cachea el resultado en localStorage.
 *
 * `difficulty: 5` = Mítico para raids Y para mazmorras M+, así que un mismo log
 * puede mezclar pulls de mazmorra. Para evitar contaminar el recap, se restringe
 * a los encounters reales del raid (los de `worldData.zone.encounters`).
 */
export async function fetchTierReports(params: FetchTierReportsParams): Promise<RecapRawFight[]> {
  const difficulty = params.difficulty ?? 5;
  const cacheKey = recapCacheKey(params);

  if (!params.forceRefresh) {
    const cached = readRecapCache(cacheKey);
    if (cached) {
      params.onProgress?.(1, 1);
      return cached;
    }
  }

  // Whitelist de encounters del raid de esta zona (descarta jefes de mazmorra M+
  // que comparten difficulty 5 y pueden aparecer en los mismos logs).
  const zoneData = await gql<{ worldData: { zone: { encounters: { id: number }[] } | null } }>(
    `query RecapZoneEncounters($zoneID: Int!) {
      worldData { zone(id: $zoneID) { encounters { id } } }
    }`,
    { zoneID: params.zoneID },
  );
  const raidEncounterIds = new Set(
    (zoneData.worldData?.zone?.encounters || []).map(e => e.id),
  );

  const query = `
    query RecapReports($userID: Int!, $zoneID: Int!, $page: Int!, $difficulty: Int!) {
      reportData {
        reports(userID: $userID, zoneID: $zoneID, limit: 25, page: $page) {
          data {
            code
            startTime
            fights(difficulty: $difficulty) {
              id
              encounterID
              name
              kill
              fightPercentage
              bossPercentage
              lastPhase
              startTime
              endTime
            }
          }
          current_page
          last_page
          has_more_pages
        }
      }
    }
  `;

  const out: RecapRawFight[] = [];
  let page = 1;
  // Tope duro por seguridad ante respuestas inesperadas del API.
  for (let i = 0; i < 200; i++) {
    const data = await gql<any>(query, { userID: params.userID, zoneID: params.zoneID, page, difficulty });
    const conn = data.reportData?.reports;
    const reports: any[] = conn?.data || [];

    for (const report of reports) {
      const reportStart: number = report.startTime;
      for (const fight of report.fights || []) {
        if (!fight || fight.encounterID === 0) continue; // descartar trash
        // Si conocemos los encounters del raid, descartar lo que no sea de la zona
        // (jefes de mazmorra M+ en difficulty 5, otros raids en el mismo log).
        if (raidEncounterIds.size > 0 && !raidEncounterIds.has(fight.encounterID)) continue;
        out.push({
          reportCode: report.code,
          fightId: fight.id,
          encounterID: fight.encounterID,
          name: fight.name || `Encounter ${fight.encounterID}`,
          kill: !!fight.kill,
          fightPercentage: fight.fightPercentage ?? null,
          bossPercentage: fight.bossPercentage ?? null,
          lastPhase: fight.lastPhase ?? null,
          startTimeAbs: reportStart + fight.startTime,
          endTimeAbs: reportStart + fight.endTime,
        });
      }
    }

    const lastPage: number = conn?.last_page ?? page;
    params.onProgress?.(conn?.current_page ?? page, lastPage);

    if (!conn?.has_more_pages) break;
    page = (conn?.current_page ?? page) + 1;
  }

  writeRecapCache(cacheKey, out);
  return out;
}

export interface ReportFightsWithPhases {
  fights: import('../types/warcraftlogs').ReportFight[];
  phases: import('../types/warcraftlogs').ReportEncounterPhases[];
}

export async function getReportFightsWithPhases(code: string): Promise<ReportFightsWithPhases> {
  const query = `
    query GetReportFights($code: String!) {
      reportData {
        report(code: $code) {
          fights(killType: Encounters) {
            id
            name
            encounterID
            startTime
            endTime
            difficulty
            kill
            size
            lastPhase
            lastPhaseIsIntermission
            bossPercentage
            fightPercentage
          }
          phases {
            encounterID
            separatesWipes
            phases {
              id
              name
              isIntermission
            }
          }
        }
      }
    }
  `;
  const data = await gql<any>(query, { code });
  const report = data.reportData?.report;
  return {
    fights: report?.fights || [],
    phases: report?.phases || [],
  };
}

export async function getReportFights(code: string): Promise<import('../types/warcraftlogs').ReportFight[]> {
  const { fights } = await getReportFightsWithPhases(code);
  return fights;
}

/** Rendimiento de un jugador en un pull concreto, según los rankings del reporte. */
export interface FightPlayerRank {
  /** DPS con el que WCL rankea el parse. */
  dps: number;
  /** Parse global (percentil) sobre todos los parses del boss/dificultad. */
  rankPercent: number | null;
  /** Parse dentro del bracket de item level. */
  bracketPercent: number | null;
  /** Item level del bracket. */
  ilvl: number | null;
  rank: number | null;
  totalParses: number | null;
}

/**
 * Parse y DPS de un jugador en un pull, leídos de `report.rankings`.
 *
 * Devuelve null cuando el pull no tiene ranking: WCL solo rankea kills, así que
 * en wipes (y en contenido no rankeable) no hay parse que mostrar.
 */
export async function getFightPlayerRank(
  code: string,
  fightID: number,
  playerName: string,
): Promise<FightPlayerRank | null> {
  const data = await gql<{ reportData: { report: { rankings: unknown } } }>(
    `query GetFightRankings($code: String!, $fightID: Int!) {
      reportData { report(code: $code) { rankings(fightIDs: [$fightID]) } }
    }`,
    { code, fightID },
  );

  const rankings = data.reportData?.report?.rankings as
    | { data?: { roles?: Record<string, { characters?: RankedCharacter[] }> }[] }
    | null;
  const entry = rankings?.data?.[0];
  if (!entry?.roles) return null;

  const target = playerName.toLowerCase();
  for (const role of Object.values(entry.roles)) {
    const found = role?.characters?.find(c => c.name?.toLowerCase() === target);
    if (found) {
      return {
        dps: found.amount ?? 0,
        rankPercent: found.rankPercent ?? null,
        bracketPercent: found.bracketPercent ?? null,
        ilvl: found.bracketData ?? null,
        rank: found.rank ?? null,
        totalParses: found.totalParses ?? null,
      };
    }
  }
  return null;
}

interface RankedCharacter {
  name?: string;
  amount?: number;
  rankPercent?: number;
  bracketPercent?: number;
  bracketData?: number;
  rank?: number;
  totalParses?: number;
}

// ── Blightfall (DK Unholy) ─────────────────────────────────────────────────────

export interface PlayerAbilityEventsResponse {
  fightStartTime: number;
  fightEndTime: number;
  actorId: number;
  events: any[];
}

/**
 * Eventos de un jugador en un fight filtrados a un set de habilidades
 * (casts, debuffs y daño, incluidos ticks). Se usa para analizar Blightfall
 * sin bajar el log completo del jugador.
 */
export async function fetchPlayerAbilityEvents(
  code: string,
  fightID: number,
  playerName: string,
  abilityIds: number[],
): Promise<PlayerAbilityEventsResponse> {
  const data = await gql<any>(`
    query GetFightActors($code: String!, $fightID: Int!) {
      reportData {
        report(code: $code) {
          fights(fightIDs: [$fightID]) { id startTime endTime }
          masterData { actors(type: "Player") { id name } }
        }
      }
    }
  `, { code, fightID });

  const report = data.reportData?.report;
  const fight = report?.fights?.[0];
  if (!fight) throw new Error(`Fight ${fightID} no encontrado en ${code}`);
  const actor = (report.masterData?.actors || []).find((a: any) => a.name === playerName);
  if (!actor) throw new Error(`${playerName} no encontrado en ${code}`);

  const filter = `ability.id in (${abilityIds.join(',')})`;
  const events = await fetchRemainingPages(
    code, fightID, 'All',
    `sourceID: ${actor.id}, filterExpression: ${JSON.stringify(filter)}`,
    fight.startTime, fight.endTime,
  );

  return { fightStartTime: fight.startTime, fightEndTime: fight.endTime, actorId: actor.id, events };
}

export interface FetchPlayerEventsParams {
  code: string;
  fightID: number;
  playerName: string;
  /** Enemy debuff ids to filter server-side (spec DoTs on the boss). Defaults to
   *  the Unholy DK plagues for backward compatibility. */
  debuffIds?: number[];
  /** Pet-targeted buff ids needing a dedicated ability-filtered query (e.g.
   *  Commander of the Dead). Defaults to Commander for backward compatibility. */
  petBuffIds?: number[];
  /** Midnight Falls Mythic: rastrear el debuff "Glimmering" (mecánica de llevar
   *  el Dawn Crystal). Añade una query extra de debuffs sobre aliados y trae el
   *  icono de la habilidad desde masterData. */
  trackCrystalDebuff?: boolean;
  /** Rol del spec. 'healer' añade el stream de Healing y calcula HPS desde el
   *  summary table. Omitir → 'dps' (comportamiento previo). */
  role?: 'dps' | 'healer';
}

/** Nombre del debuff de la mecánica del Dawn Crystal en Midnight Falls. */
export const CRYSTAL_DEBUFF_NAME = 'Glimmering';

export interface CombatantInfo {
  /** WoW spec id (252 = Unholy DK). Confirms which spec the log is for. */
  specID: number | null;
  /** Melee haste rating from CombatantInfo, used to approximate the real GCD. */
  hasteRating: number | null;
  /** Average item level computed from the equipped gear. */
  gearIlvl: number | null;
  /** Raw talent tree ({ id, rank, nodeID }). Node ids, NOT spell ids — kept
   *  for a future node→spell mapping. Talent gating is done by log presence. */
  talentTree: any[];
}

export interface PlayerEventsResponse {
  fightStartTime: number;
  fightEndTime: number;
  actorId: number;
  bossId: number;
  bossName: string;
  ilvl: number;
  /** Daño directo del jugador por segundo (no incluye mascotas). */
  dps: number;
  /** Curación efectiva por segundo (sin overheal). 0 para specs de daño. */
  hps: number;
  /** Rendimiento del rol: `hps` para healers, `dps` para el resto. Es el número
   *  que el UI muestra como métrica principal del pull. */
  throughput: number;
  /** Transiciones de fase del combate (timestamps absolutos del reporte, ms).
   *  Vacío si el jefe no tiene fases o el log no las registró. */
  phaseTransitions: { id: number; startTime: number }[];
  /** Eventos del debuff Glimmering en el combate (solo si trackCrystalDebuff). */
  crystalDebuffs: any[];
  /** Icono/id de Glimmering desde masterData (solo si trackCrystalDebuff). */
  crystalAbility: { gameID: number; name: string; icon: string } | null;
  combatant: CombatantInfo;
  events: {
    casts: any[];
    buffs: any[];
    debuffs: any[];
    meleeHits: any[];
    resources: any[];
    summons: any[];
    /** Eventos de curación del jugador (heal/absorbed). Solo se piden con role
     *  'healer'; vacío para specs de daño. */
    heals: any[];
  };
}

/**
 * WCL caps each `events` page at `limit` and returns a `nextPageTimestamp` when
 * more events remain. The previous single-page fetch silently truncated long
 * fights (e.g. damage events in AoE). This continues paging from a given
 * timestamp until the API reports no more pages.
 *
 * @param argsString extra GraphQL args inlined into the query (e.g.
 *        `sourceID: 20` or `hostilityType: Enemies, filterExpression: "..."`).
 *        Values come from us / the API, never from raw user input.
 */
async function fetchRemainingPages(
  code: string,
  fightID: number,
  dataType: string,
  argsString: string,
  fromTimestamp: number,
  endTime: number,
): Promise<any[]> {
  const all: any[] = [];
  let pageStart = fromTimestamp;
  // Hard cap to avoid an infinite loop if the API ever misbehaves.
  for (let i = 0; i < 50 && pageStart != null; i++) {
    const query = `
      query GetEventsPage($code: String!, $fightID: Int!, $start: Float!, $end: Float!) {
        reportData {
          report(code: $code) {
            events(fightIDs: [$fightID], dataType: ${dataType}, startTime: $start, endTime: $end, limit: 10000, ${argsString}) {
              data
              nextPageTimestamp
            }
          }
        }
      }
    `;
    const data = await gql<any>(query, { code, fightID, start: pageStart, end: endTime });
    const ev = data.reportData?.report?.events;
    const pageData = Array.isArray(ev?.data) ? ev.data : (ev?.data?.data || []);
    all.push(...pageData);
    pageStart = ev?.nextPageTimestamp ?? null;
  }
  return all;
}

export async function fetchPlayerEvents(params: FetchPlayerEventsParams): Promise<PlayerEventsResponse> {
  const actorsQuery = `
    query GetActorsAndFight($code: String!, $fightID: Int!) {
      reportData {
        report(code: $code) {
          fights(fightIDs: [$fightID]) {
            startTime
            endTime
            name
            encounterID
            phaseTransitions {
              id
              startTime
            }
          }
          masterData {
            actors {
              id
              name
              type
              subType
            }
            ${params.trackCrystalDebuff ? 'abilities { gameID name icon }' : ''}
          }
          summaryTable: table(fightIDs: [$fightID], dataType: Summary)
        }
      }
    }
  `;

  const actorsData = await gql<any>(actorsQuery, {
    code: params.code,
    fightID: params.fightID,
  });

  const report = actorsData.reportData?.report;
  const fight = report?.fights?.[0];
  if (!fight) {
    throw new Error(`Combate ${params.fightID} no encontrado en el reporte ${params.code}`);
  }

  const actors = report?.masterData?.actors || [];
  const player = actors.find((a: any) => a.name.toLowerCase() === params.playerName.toLowerCase());
  if (!player) {
    throw new Error(`Jugador ${params.playerName} no encontrado en el reporte ${params.code}`);
  }

  const sourceID = player.id;
  
  // Extract ilvl and DPS from Summary Table
  const tableData = report?.summaryTable?.data || {};
  const composition = tableData.composition || [];
  const playerComp = composition.find((p: any) => p.name.toLowerCase() === params.playerName.toLowerCase());
  
  let ilvl = 280; // default fallback
  if (playerComp) {
    if (playerComp.specs && playerComp.specs[0] && playerComp.specs[0].itemLevel) {
      ilvl = playerComp.specs[0].itemLevel;
    } else if (playerComp.itemLevel) {
      ilvl = playerComp.itemLevel;
    }
  }

  const damageDone = tableData.damageDone || [];
  const playerDamage = damageDone.find((p: any) => p.name.toLowerCase() === params.playerName.toLowerCase());
  const totalDamage = playerDamage?.total || 0;
  const fightDurationSec = (fight.endTime - fight.startTime) / 1000;
  const dps = fightDurationSec > 0 ? Math.round(totalDamage / fightDurationSec) : 0;

  // HPS desde el summary table (`healingDone.total` ya es curación EFECTIVA,
  // sin overheal). Se calcula siempre: un DPS puede tener curación residual y
  // el coste es cero, ya que la tabla viene en la misma query.
  const healingDone = tableData.healingDone || [];
  const playerHealing = healingDone.find((p: any) => p.name.toLowerCase() === params.playerName.toLowerCase());
  const totalHealing = playerHealing?.total || 0;
  const hps = fightDurationSec > 0 ? Math.round(totalHealing / fightDurationSec) : 0;

  // NOTA: combinar sourceID con hostilityType: Enemies devuelve 0 eventos para
  // Debuffs (la perspectiva source/target se invierte en eventos hostiles).
  // Filtramos por habilidad en el servidor (para no superar el límite de 10k
  // eventos) y por jugador en el cliente, más abajo.
  const debuffIds = params.debuffIds ?? [SPELL_IDS.virulent_plague, SPELL_IDS.dread_plague];
  const hasDebuffs = debuffIds.length > 0;
  const debuffFilter = `ability.id in (${debuffIds.join(', ')})`;
  // Pet-targeted buffs (e.g. Commander) need a dedicated ability-filtered query.
  // Current specs use at most one such buff; default to Unholy's Commander.
  const petBuffIds = params.petBuffIds ?? [COMMANDER_OF_THE_DEAD_BUFF];
  const petBuffId = petBuffIds[0];
  const hasPetBuffs = petBuffIds.length > 0;
  // Glimmering se filtra por nombre (no conocemos el spell id de antemano).
  // Es un debuff sobre aliados, así que va sin hostilityType (Friendlies por defecto)
  // y sin sourceID (lo aplica el jefe); el portador se resuelve por targetID.
  const crystalFilter = `ability.name = "${CRYSTAL_DEBUFF_NAME}"`;
  // `includeResources: true` adjunta a cada cast el estado del jugador en ese
  // instante: classResources (maná = type 0), hitPoints/maxHitPoints del objetivo,
  // stats e itemLevel. Es la única vía para leer maná — sin este flag los eventos
  // no traen classResources (verificado contra la API).
  const isHealer = params.role === 'healer';
  // Primera página de cada dataType en una sola query (1 round-trip en el caso
  // común). Cada bloque pide `nextPageTimestamp`; solo los dataTypes que saturan
  // el límite (normalmente DamageDone en AoE) harán llamadas extra de paginación.
  // CombatantInfo es un único evento al inicio del combate, no necesita paginar.
  const eventsQuery = `
    query GetPlayerEvents($code: String!, $fightID: Int!, $sourceID: Int!) {
      reportData {
        report(code: $code) {
          combatantInfo: events(fightIDs: [$fightID], dataType: CombatantInfo, sourceID: $sourceID) { data }
          casts: events(fightIDs: [$fightID], dataType: Casts, sourceID: $sourceID, includeResources: true, limit: 10000) { data nextPageTimestamp }
          buffs: events(fightIDs: [$fightID], dataType: Buffs, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
          ${isHealer ? `heals: events(fightIDs: [$fightID], dataType: Healing, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }` : ''}
          ${hasPetBuffs ? `petBuffs: events(fightIDs: [$fightID], dataType: Buffs, sourceID: $sourceID, abilityID: ${petBuffId}, limit: 10000) { data nextPageTimestamp }` : ''}
          ${hasDebuffs ? `debuffs: events(fightIDs: [$fightID], dataType: Debuffs, hostilityType: Enemies, filterExpression: ${JSON.stringify(debuffFilter)}, limit: 10000) { data nextPageTimestamp }` : ''}
          ${params.trackCrystalDebuff ? `crystalDebuffs: events(fightIDs: [$fightID], dataType: Debuffs, filterExpression: ${JSON.stringify(crystalFilter)}, limit: 10000) { data nextPageTimestamp }` : ''}
          damage: events(fightIDs: [$fightID], dataType: DamageDone, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
          resources: events(fightIDs: [$fightID], dataType: Resources, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
          summons: events(fightIDs: [$fightID], dataType: Summons, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
        }
      }
    }
  `;

  const eventsData = await gql<any>(eventsQuery, {
    code: params.code,
    fightID: params.fightID,
    sourceID,
  });

  const repEvents = eventsData.reportData?.report;

  // Junta la primera página con las páginas restantes (si las hay) para cada dataType.
  const collectPaged = async (
    block: any,
    dataType: string,
    argsString: string,
  ): Promise<any[]> => {
    const firstPage = Array.isArray(block?.data) ? block.data : (block?.data?.data || []);
    const next = block?.nextPageTimestamp ?? null;
    if (next == null) {
      return firstPage;
    }
    const rest = await fetchRemainingPages(
      params.code,
      params.fightID,
      dataType,
      argsString,
      next,
      fight.endTime,
    );
    return [...firstPage, ...rest];
  };

  // La paginación debe repetir `includeResources` o las páginas 2+ perderían el maná.
  const castArgs = `sourceID: ${sourceID}, includeResources: true`;
  const srcArgs = `sourceID: ${sourceID}`;
  const debuffArgs = `hostilityType: Enemies, filterExpression: ${JSON.stringify(debuffFilter)}`;

  // Commander of the Dead buffs land on the PETS, not the player, so they're
  // absent from the general (sourceID) Buffs stream and need a dedicated
  // ability-filtered query. We merge them into `buffs` so the analyzer sees them.
  const petBuffArgs = `sourceID: ${sourceID}, abilityID: ${petBuffId}`;

  const crystalArgs = `filterExpression: ${JSON.stringify(crystalFilter)}`;

  const [casts, playerBuffs, petBuffs, debuffsRaw, meleeHits, resources, summons, crystalDebuffs, heals] = await Promise.all([
    collectPaged(repEvents?.casts, 'Casts', castArgs),
    collectPaged(repEvents?.buffs, 'Buffs', srcArgs),
    collectPaged(repEvents?.petBuffs, 'Buffs', petBuffArgs),
    collectPaged(repEvents?.debuffs, 'Debuffs', debuffArgs),
    collectPaged(repEvents?.damage, 'DamageDone', srcArgs),
    collectPaged(repEvents?.resources, 'Resources', srcArgs),
    collectPaged(repEvents?.summons, 'Summons', srcArgs),
    params.trackCrystalDebuff
      ? collectPaged(repEvents?.crystalDebuffs, 'Debuffs', crystalArgs)
      : Promise.resolve([] as any[]),
    isHealer
      ? collectPaged(repEvents?.heals, 'Healing', srcArgs)
      : Promise.resolve([] as any[]),
  ]);

  const crystalAbility = params.trackCrystalDebuff
    ? (report?.masterData?.abilities || []).find((a: any) => a?.name === CRYSTAL_DEBUFF_NAME) || null
    : null;

  const buffs = [...playerBuffs, ...petBuffs];

  // CombatantInfo: spec, haste real (para GCD), ilvl del gear y talentTree crudo.
  const ciEvent = (repEvents?.combatantInfo?.data || [])[0] || {};
  const gear = Array.isArray(ciEvent.gear) ? ciEvent.gear : [];
  // Camisa y tabardo reportan itemLevel 1 (slots vacíos, 0) y hunden el promedio
  // ~18 puntos; WCL los excluye de su ilvl mostrado, así que filtramos > 1.
  const gearIlvls = gear
    .map((g: any) => g?.itemLevel)
    .filter((n: any) => typeof n === 'number' && n > 1);
  const gearIlvl = gearIlvls.length
    ? Math.round(gearIlvls.reduce((a: number, b: number) => a + b, 0) / gearIlvls.length)
    : null;

  const combatant: CombatantInfo = {
    specID: typeof ciEvent.specID === 'number' ? ciEvent.specID : null,
    hasteRating: typeof ciEvent.hasteMelee === 'number' ? ciEvent.hasteMelee : null,
    gearIlvl,
    talentTree: Array.isArray(ciEvent.talentTree) ? ciEvent.talentTree : [],
  };

  // El ilvl del gear es más fiable que el parseo del summaryTable (que cae a 280).
  const resolvedIlvl = gearIlvl ?? ilvl;

  return {
    fightStartTime: fight.startTime,
    fightEndTime: fight.endTime,
    actorId: sourceID,
    bossId: fight.encounterID || 0,
    bossName: fight.name || 'Unknown Boss',
    ilvl: resolvedIlvl,
    dps,
    hps,
    throughput: isHealer ? hps : dps,
    phaseTransitions: fight.phaseTransitions || [],
    crystalDebuffs,
    crystalAbility,
    combatant,
    events: {
      casts,
      buffs,
      debuffs: debuffsRaw.filter((e: any) => e.sourceID === sourceID),
      meleeHits,
      resources,
      summons,
      heals,
    },
  };
}



// ── Ventana de Dominion of Argus: fetch liviano ───────────────────────────────

export interface FetchArgusEventsParams {
  code: string;
  fightID: number;
  playerName: string;
}

export interface ArgusEventsResponse {
  fightStartTime: number;
  fightEndTime: number;
  actorId: number;
  /** Nombre del jefe del pull, tal como lo reporta el log. */
  bossName: string;
  events: { casts: any[]; buffs: any[]; summons: any[] };
}

/**
 * Trae SOLO los streams que necesita `analyzeArgusWindows`: Casts (los hechizos
 * de la ventana), Buffs (para delimitar Dominion of Argus) y Summons (demonios).
 *
 * Es deliberadamente más barato que `fetchPlayerEvents`, que además descarga
 * DamageDone, Resources, Debuffs, CombatantInfo y el summary table. Analizar 20
 * parses de golpe multiplica ese coste contra el rate limit por puntos de WCL
 * sin aportar nada: el DPS y el ilvl del Top 20 ya vienen en la propia entrada
 * del ranking.
 */
export async function fetchArgusEvents(params: FetchArgusEventsParams): Promise<ArgusEventsResponse> {
  const metaData = await gql<any>(
    `query GetArgusFightMeta($code: String!, $fightID: Int!) {
      reportData {
        report(code: $code) {
          fights(fightIDs: [$fightID]) { startTime endTime name }
          masterData { actors { id name type } }
        }
      }
    }`,
    { code: params.code, fightID: params.fightID },
  );

  const report = metaData.reportData?.report;
  const fight = report?.fights?.[0];
  if (!fight) {
    throw new Error(`Combate ${params.fightID} no encontrado en el reporte ${params.code}`);
  }

  const target = params.playerName.toLowerCase();
  const player = (report?.masterData?.actors || []).find(
    (a: any) => a?.type === 'Player' && a?.name?.toLowerCase() === target,
  );
  if (!player) {
    throw new Error(`Jugador ${params.playerName} no encontrado en el reporte ${params.code}`);
  }
  const sourceID: number = player.id;

  const eventsData = await gql<any>(
    `query GetArgusEvents($code: String!, $fightID: Int!, $sourceID: Int!) {
      reportData {
        report(code: $code) {
          casts: events(fightIDs: [$fightID], dataType: Casts, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
          buffs: events(fightIDs: [$fightID], dataType: Buffs, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
          summons: events(fightIDs: [$fightID], dataType: Summons, sourceID: $sourceID, limit: 10000) { data nextPageTimestamp }
        }
      }
    }`,
    { code: params.code, fightID: params.fightID, sourceID },
  );

  const blocks = eventsData.reportData?.report;
  const srcArgs = `sourceID: ${sourceID}`;

  // Primera página + las que falten. Para un solo jugador casi nunca pagina,
  // pero un pull muy largo puede pasarse del límite de 10k en Casts.
  const collect = async (block: any, dataType: string): Promise<any[]> => {
    const firstPage = Array.isArray(block?.data) ? block.data : (block?.data?.data || []);
    const next = block?.nextPageTimestamp ?? null;
    if (next == null) return firstPage;
    const rest = await fetchRemainingPages(
      params.code, params.fightID, dataType, srcArgs, next, fight.endTime,
    );
    return [...firstPage, ...rest];
  };

  const [casts, buffs, summons] = await Promise.all([
    collect(blocks?.casts, 'Casts'),
    collect(blocks?.buffs, 'Buffs'),
    collect(blocks?.summons, 'Summons'),
  ]);

  return {
    fightStartTime: fight.startTime,
    fightEndTime: fight.endTime,
    actorId: sourceID,
    bossName: fight.name || 'Unknown Boss',
    events: { casts, buffs, summons },
  };
}

// ── CombatantInfo de un pull completo ────────────────────────────────────────

export interface FightCombatantParams {
  code: string;
  fightID: number;
}

export interface FightActor {
  id: number;
  name: string;
  server: string | null;
  /** Clase del actor ("DeathKnight"), tal y como la reporta masterData. */
  subType: string | null;
}

export interface FightCombatantInfo {
  actors: FightActor[];
  /** Un evento CombatantInfo por jugador del pull, con `sourceID` para cruzarlos. */
  combatants: any[];
}

/**
 * Baja el `CombatantInfo` de **todos** los jugadores de un pull en una sola
 * consulta. Es el evento que lleva las estadísticas (crítico, celeridad,
 * maestría, versatilidad…) y el `setID` de cada pieza, cosas que el ranking no
 * devuelve.
 *
 * Pedirlo sin `sourceID` cuesta lo mismo que pedir el de un solo jugador y
 * devuelve los ~20 del raid, así que un análisis del Top 20 necesita una
 * consulta por *pull*, no por jugador. `masterData.actors` viene en la misma
 * llamada porque hace falta para resolver nombre+reino → `sourceID`.
 *
 * Es genérico a propósito: no filtra por clase ni spec.
 */
export async function fetchFightCombatantInfo(
  params: FightCombatantParams,
): Promise<FightCombatantInfo> {
  const data = await gql<{
    reportData: {
      report: {
        masterData: { actors: FightActor[] | null } | null;
        events: { data: any[] | null } | null;
      } | null;
    };
  }>(`
    query GetFightCombatantInfo($code: String!, $fightID: Int!) {
      reportData {
        report(code: $code) {
          masterData { actors(type: "Player") { id name server subType } }
          events(fightIDs: [$fightID], dataType: CombatantInfo) { data }
        }
      }
    }
  `, { code: params.code, fightID: params.fightID });

  const report = data?.reportData?.report;
  return {
    actors: report?.masterData?.actors ?? [],
    combatants: report?.events?.data ?? [],
  };
}

// ── Objetos del juego (nombre + icono por id) ────────────────────────────────

export interface GameItem {
  id: number;
  name: string;
  icon: string | null;
}

/** Memoria de proceso: los ids se repiten muchísimo entre análisis. */
const _itemCache = new Map<number, GameItem | null>();

/** Ids por consulta. Se usan alias de GraphQL, así que van todos en un viaje. */
const ITEM_CHUNK = 100;

/**
 * Resuelve nombre e icono de objetos por id, usando `gameData.item` de la
 * propia API de WCL — no hace falta Wowhead ni la API de Blizzard.
 *
 * Existe porque WCL no es simétrica: el `gear` del ranking trae `name`, pero
 * las **gemas** solo traen `id` en las dos fuentes, así que sin esto se quedan
 * en un número. Se piden en lote con alias (`i240890: item(id: 240890)`); un id
 * desconocido vuelve como `null` sin tumbar el resto de la consulta.
 *
 * Los resultados se memorizan en el proceso: pedir las mismas gemas otra vez
 * no cuesta nada.
 */
export async function fetchItems(ids: number[]): Promise<Record<number, GameItem>> {
  const wanted = [...new Set(ids)].filter(id => Number.isFinite(id) && id > 0);
  const missing = wanted.filter(id => !_itemCache.has(id));

  for (let i = 0; i < missing.length; i += ITEM_CHUNK) {
    const chunk = missing.slice(i, i + ITEM_CHUNK);
    const query = `{ gameData { ${chunk
      .map(id => `i${id}: item(id: ${id}) { id name icon }`)
      .join(' ')} } }`;

    try {
      const data = await gql<{ gameData: Record<string, GameItem | null> }>(query);
      const game = data?.gameData ?? {};
      for (const id of chunk) {
        _itemCache.set(id, game[`i${id}`] ?? null);
      }
    } catch {
      // Un fallo aquí solo deja los objetos sin nombre; no se cachea el fallo
      // para poder reintentar más adelante.
    }
  }

  const out: Record<number, GameItem> = {};
  for (const id of wanted) {
    const item = _itemCache.get(id);
    if (item) out[id] = item;
  }
  return out;
}

// ── Eventos de rotación (casts y auras de un jugador en un pull) ─────────────

export interface RotationEvent {
  /** Milisegundos desde el inicio del pull. */
  at: number;
  /** Nombre de la habilidad, ya resuelto con `masterData.abilities`. */
  name: string;
  /** `cast`, o el tipo de evento de aura (`applybuff`, `removebuff`…). */
  type: string;
}

export interface RotationEvents {
  fightDurationMs: number;
  casts: RotationEvent[];
  auras: RotationEvent[];
}

export interface RotationEventsParams {
  code: string;
  fightID: number;
  /** Nombre del jugador tal y como aparece en el log. */
  playerName: string;
  /** Auras que interesan; el resto no se pide. */
  auraNames: string[];
}

/** Escapa un literal para una `filterExpression` de WCL. */
function quote(value: string): string {
  const BACKSLASH = String.fromCharCode(92);
  const escaped = value
    .split(BACKSLASH)
    .join(BACKSLASH + BACKSLASH)
    .split("'")
    .join(BACKSLASH + "'");
  return "'" + escaped + "'";
}

/**
 * Trae los casts de un jugador y las auras que se le piden, en **una** consulta.
 *
 * Se filtra en el servidor con `filterExpression` por dos motivos: sin filtro un
 * pull de 4 minutos devuelve >10.000 eventos de aura de todo el raid y la API
 * empieza a paginar (`nextPageTimestamp`), y además bajar eso 20 veces sería
 * absurdo cuando solo interesan tres o cuatro auras. Filtrado se queda en ~300
 * casts y ~400 auras por jugador, que entran de sobra en una página.
 *
 * El filtro va por **nombre** y no por id porque los ids hay que resolverlos
 * antes con otra consulta, y porque así el mismo código vale para cualquier
 * spec sin una tabla de ids que mantener cada parche.
 */
export async function fetchRotationEvents(
  params: RotationEventsParams,
): Promise<RotationEvents> {
  const who = quote(params.playerName);
  const auraList = params.auraNames.map(quote).join(', ');

  const data = await gql<{
    reportData: {
      report: {
        masterData: { abilities: { gameID: number; name: string }[] | null } | null;
        fights: { startTime: number; endTime: number }[] | null;
        casts: { data: any[] | null } | null;
        auras: { data: any[] | null } | null;
      } | null;
    };
  }>(`
    query GetRotationEvents($code: String!, $fightID: Int!) {
      reportData {
        report(code: $code) {
          masterData { abilities { gameID name } }
          fights(fightIDs: [$fightID]) { startTime endTime }
          casts: events(
            fightIDs: [$fightID]
            dataType: Casts
            limit: 5000
            filterExpression: "source.name = ${who}"
          ) { data }
          auras: events(
            fightIDs: [$fightID]
            dataType: Buffs
            limit: 5000
            filterExpression: "target.name = ${who} and ability.name in (${auraList})"
          ) { data }
        }
      }
    }
  `, { code: params.code, fightID: params.fightID });

  const report = data?.reportData?.report;
  const fight = report?.fights?.[0];
  const t0 = fight?.startTime ?? 0;

  const names = new Map<number, string>(
    (report?.masterData?.abilities ?? []).map(a => [a.gameID, a.name]),
  );
  const nameOf = (id: unknown) =>
    names.get(Number(id)) ?? `#${id}`;

  const map = (rows: any[] | null | undefined, fallbackType: string): RotationEvent[] =>
    (rows ?? []).map(e => ({
      at: Number(e.timestamp) - t0,
      name: nameOf(e.abilityGameID),
      type: typeof e.type === 'string' ? e.type : fallbackType,
    }));

  return {
    fightDurationMs: fight ? fight.endTime - fight.startTime : 0,
    casts: map(report?.casts?.data, 'cast'),
    auras: map(report?.auras?.data, 'applybuff'),
  };
}

// ── Stats del personaje al iniciar el combate ─────────────────────────────────

/** Stats de un jugador en el pull. Todo en rating, tal como lo reporta el log. */
export interface PlayerStats {
  ilvl: number | null;
  primary: { name: 'Strength' | 'Agility' | 'Intellect'; value: number };
  stamina: number;
  crit: number;
  haste: number;
  mastery: number;
  versatility: number;
  leech: number;
  avoidance: number;
  speed: number;
}

/** Stats más los consumibles usados en ese pull. */
export interface PlayerSnapshot extends PlayerStats {
  flask: Consumable | null;
  potions: UsedPotion[];
}

const SHIRT_SLOT = 3;
const MAIN_HAND_SLOT = 15;
const OFF_HAND_SLOT = 16;
const TABARD_SLOT = 17;

/** ilvl equipado: 16 slots, sin camisa ni tabardo; un arma a dos manos cuenta doble. */
function equippedItemLevel(gear: any[]): number | null {
  const level = (slot: number) => (gear[slot]?.id ? Number(gear[slot].itemLevel) || 0 : 0);
  let total = 0;
  for (let slot = 0; slot < TABARD_SLOT; slot++) {
    if (slot !== SHIRT_SLOT) total += level(slot);
  }
  if (!level(OFF_HAND_SLOT)) total += level(MAIN_HAND_SLOT);
  return total > 0 ? total / 16 : null;
}

/** Firma del equipo, para emparejar un parse con su CombatantInfo. */
function gearSignature(gear?: { id?: number | string }[]): string {
  return (gear ?? []).map(item => Number(item?.id) || 0).join(',');
}

const normalizeRealm = (realm?: string | null) =>
  (realm ?? '').toLowerCase().replace(/['’\s-]/g, '');

/**
 * Lee las stats de un parse del ranking desde el evento CombatantInfo, que WoW
 * registra al empezar el combate (incluye los buffs activos en ese momento:
 * frasco, comida, buffs de raid…).
 *
 * Los parses anónimos no traen nombre real, así que se localizan por su equipo:
 * requiere que el ranking se haya pedido con `includeCombatantInfo`.
 */
export async function fetchPlayerStats(entry: RankingEntry): Promise<PlayerSnapshot> {
  const { code, fightID } = entry.report;
  const potionFilter = `ability.id in (${Object.keys(POTIONS).join(',')})`;
  const data = await gql<any>(`
    query GetPlayerStats($code: String!, $fightID: Int!, $potions: String!) {
      reportData {
        report(code: $code) {
          masterData { actors(type: "Player") { id name server } abilities { gameID name } }
          combatantInfo: events(fightIDs: [$fightID], dataType: CombatantInfo, limit: 1000) { data }
          potionCasts: events(fightIDs: [$fightID], dataType: Casts, limit: 10000, filterExpression: $potions) { data }
          potionBuffs: events(fightIDs: [$fightID], dataType: Buffs, limit: 10000, filterExpression: $potions) { data }
        }
      }
    }
  `, { code, fightID, potions: potionFilter });

  const report = data.reportData?.report;
  const combatants: any[] = report?.combatantInfo?.data ?? [];

  let info: any;
  if (entry.hidden) {
    const signature = gearSignature(entry.gear);
    info = signature ? combatants.find(c => gearSignature(c.gear) === signature) : undefined;
  } else {
    // Puede haber homónimos de otro reino en el mismo reporte.
    const sameName = (report?.masterData?.actors ?? []).filter((a: any) => a.name === entry.name);
    const realm = normalizeRealm(entry.server?.name);
    const sameRealm = sameName.filter((a: any) => normalizeRealm(a.server) === realm);
    const ids = new Set((sameRealm.length ? sameRealm : sameName).map((a: any) => a.id));
    info = combatants.find(c => ids.has(c.sourceID));
  }
  if (!info || typeof info.mastery !== 'number') throw new Error('El log no incluye sus stats');

  // Pociones sin mapear: solo cuesta otra consulta si el reporte contiene alguna.
  const abilities = report?.masterData?.abilities ?? [];
  const unknownIds = unknownPotionIds(abilities);
  let potionCasts: any[] = report?.potionCasts?.data ?? [];
  if (unknownIds.length) {
    const extra = await gql<any>(`
      query GetUnknownPotions($code: String!, $fightID: Int!, $sourceID: Int!, $potions: String!) {
        reportData {
          report(code: $code) {
            events(fightIDs: [$fightID], dataType: Casts, sourceID: $sourceID, limit: 10000, filterExpression: $potions) { data }
          }
        }
      }
    `, { code, fightID, sourceID: info.sourceID, potions: `ability.id in (${unknownIds.join(',')})` });
    potionCasts = potionCasts.concat(extra.reportData?.report?.events?.data ?? []);
  }

  const primaries: PlayerStats['primary'][] = [
    { name: 'Strength',  value: info.strength  ?? 0 },
    { name: 'Agility',   value: info.agility   ?? 0 },
    { name: 'Intellect', value: info.intellect ?? 0 },
  ];

  return {
    ilvl: equippedItemLevel(info.gear ?? []),
    // La stat principal de la spec siempre es, con mucha diferencia, la mayor.
    primary: primaries.reduce((best, p) => (p.value > best.value ? p : best)),
    stamina:     info.stamina ?? 0,
    crit:        info.critSpell ?? 0,
    haste:       info.hasteSpell ?? 0,
    mastery:     info.mastery,
    versatility: info.versatilityDamageDone ?? 0,
    leech:       info.leech ?? 0,
    avoidance:   info.avoidance ?? 0,
    speed:       info.speed ?? 0,
    flask:       findFlask(info.auras ?? []),
    potions:     countPotions(info.sourceID, potionCasts, report?.potionBuffs?.data ?? [], abilities),
  };
}
