/**
 * Flujo «pego un log de WarcraftLogs → elijo un pull → elijo un personaje».
 *
 * Esta lógica vivía suelta dentro de `App.tsx` (vista Analizador). Se extrae
 * aquí para que cualquier feature que arranque desde un log la reutilice sin
 * volver a copiar el parseo del link, la carga de pulls y la de jugadores.
 *
 * Solo gestiona el estado del selector; qué se hace con el jugador elegido es
 * cosa de quien use el hook. Los componentes visuales son los de `ReportPicker`.
 */
import { useCallback, useState } from 'react';
import { getReportFightsWithPhases } from '../api/warcraftlogs';
import { fetchFightPlayers } from '../utils/reportPlayers';
import type { FightPlayer } from '../utils/reportPlayers';
import type { ReportFight, ReportEncounterPhases } from '../types/warcraftlogs';

/**
 * Acepta tanto el código pelado como la URL completa del reporte.
 * Devuelve null si no hay nada aprovechable.
 */
export function parseReportCode(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const match = raw.match(/reports\/([a-zA-Z0-9]+)/);
  if (match && match[1]) return match[1];
  // Un código suelto: letras y números, sin espacios ni barras.
  return /^[a-zA-Z0-9]+$/.test(raw) ? raw : null;
}

export interface UseReportPicker {
  input: string;
  setInput: (value: string) => void;
  /** Código ya resuelto del reporte cargado, o null si aún no hay ninguno. */
  code: string | null;
  fights: ReportFight[];
  phases: ReportEncounterPhases[];
  selectedFight: ReportFight | null;
  players: FightPlayer[];
  selectedPlayer: FightPlayer | null;
  loadingFights: boolean;
  loadingPlayers: boolean;
  error: string | null;
  loadReport: () => Promise<void>;
  selectFight: (fight: ReportFight) => Promise<void>;
  selectPlayer: (player: FightPlayer) => void;
  /** Nombre real de la fase según los metadatos del reporte. */
  getPhaseName: (encounterID: number | undefined, phaseId: number) => string;
  reset: () => void;
}

export function useReportPicker(): UseReportPicker {
  const [input, setInput] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [fights, setFights] = useState<ReportFight[]>([]);
  const [phases, setPhases] = useState<ReportEncounterPhases[]>([]);
  const [selectedFight, setSelectedFight] = useState<ReportFight | null>(null);
  const [players, setPlayers] = useState<FightPlayer[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<FightPlayer | null>(null);
  const [loadingFights, setLoadingFights] = useState(false);
  const [loadingPlayers, setLoadingPlayers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setCode(null);
    setFights([]);
    setPhases([]);
    setSelectedFight(null);
    setPlayers([]);
    setSelectedPlayer(null);
    setError(null);
  }, []);

  const loadReport = useCallback(async () => {
    const parsed = parseReportCode(input);
    if (!parsed) {
      setError('Pega el link de un reporte de WarcraftLogs (o su código).');
      return;
    }

    setLoadingFights(true);
    setError(null);
    setFights([]);
    setPhases([]);
    setSelectedFight(null);
    setPlayers([]);
    setSelectedPlayer(null);
    setCode(parsed);

    try {
      const data = await getReportFightsWithPhases(parsed);
      setFights(data.fights);
      setPhases(data.phases);
      if (data.fights.length === 0) {
        setError('El reporte no tiene pulls.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando el reporte.');
    } finally {
      setLoadingFights(false);
    }
  }, [input]);

  const selectFight = useCallback(
    async (fight: ReportFight) => {
      setSelectedFight(fight);
      setPlayers([]);
      setSelectedPlayer(null);
      if (!code) return;

      setLoadingPlayers(true);
      try {
        setPlayers(await fetchFightPlayers(code, fight));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error cargando los personajes del pull.');
      } finally {
        setLoadingPlayers(false);
      }
    },
    [code],
  );

  const getPhaseName = useCallback(
    (encounterID: number | undefined, phaseId: number): string => {
      const meta = phases.find(p => p.encounterID === encounterID);
      return meta?.phases?.find(ph => ph.id === phaseId)?.name || `Fase ${phaseId}`;
    },
    [phases],
  );

  return {
    input,
    setInput,
    code,
    fights,
    phases,
    selectedFight,
    players,
    selectedPlayer,
    loadingFights,
    loadingPlayers,
    error,
    loadReport,
    selectFight,
    selectPlayer: setSelectedPlayer,
    getPhaseName,
    reset,
  };
}
