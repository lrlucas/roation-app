/**
 * Frascos y pociones de Midnight, por id de hechizo (el que registra el log).
 *
 * `itemId` e `icon` son los del objeto: el hechizo de algunas pociones tiene un
 * icono genérico. El log no dice la calidad, así que se enlaza una cualquiera.
 *
 * Para añadir uno nuevo basta una línea aquí. Mientras no esté, la tabla lo
 * muestra con un interrogante y su nombre, así que se ve qué falta.
 */

export interface Consumable {
  id: number;
  name: string;
  /** null = no está en el mapa: se pinta el interrogante. */
  icon: string | null;
  /** Objeto que enlaza a Wowhead; sin él se enlaza el hechizo. */
  itemId?: number;
}

export interface UsedPotion extends Consumable {
  count: number;
  /** Cuántas de `count` se tomaron antes del pull. */
  prepull: number;
}

type ConsumableMap = Record<number, { itemId: number; name: string; icon: string }>;

export const FLASKS: ConsumableMap = {
  1235108: { itemId: 241322, name: 'Flask of the Magisters',         icon: 'inv_12_profession_alchemy_flask_sindoreipotion_black.jpg' },
  1235110: { itemId: 241324, name: 'Flask of the Blood Knights',     icon: 'inv_12_profession_alchemy_flask_sindoreipotion_white-.jpg' },
  1235111: { itemId: 241326, name: 'Flask of the Shattered Sun',     icon: 'inv_12_profession_alchemy_flask_sindoreipotion_red--.jpg' },
  1235057: { itemId: 241320, name: 'Flask of Thalassian Resistance', icon: 'inv_12_profession_alchemy_flask_sindoreipotion_yellow.jpg' },
};

export const POTIONS: ConsumableMap = {
  // Combate
  1236994: { itemId: 241288, name: 'Potion of Recklessness', icon: 'inv_12_profession_alchemy_voidpotion_red.jpg' },
  1236616: { itemId: 241308, name: "Light's Potential",      icon: 'inv_12_profession_alchemy_lightpotion_yellow.jpg' },
  1295132: { itemId: 271887, name: 'Liquid Luster',          icon: 'inv_121_professions_alchemy_potion_amani_blue.jpg' },
  // Vida
  1295247: { itemId: 271884, name: 'Concentrated Silvermoon Health Potion', icon: 'inv_12_profession_alchemy_lightpotion_purple.jpg' },
  1234768: { itemId: 241304, name: 'Silvermoon Health Potion',              icon: 'inv_12_profession_alchemy_lightpotion_orange.jpg' },
  1238009: { itemId: 244839, name: 'Invigorating Healing Potion',           icon: 'inv_alchemy_70_flask04.jpg' },
  1262857: { itemId: 258138, name: 'Potent Healing Potion',                 icon: 'inv_alchemy_80_potion01red.jpg' },
  // Maná
  1236648: { itemId: 241300, name: 'Lightfused Mana Potion', icon: 'inv_12_profession_alchemy_lightpotion_blue.jpg' },
};

interface LogAbility { gameID: number; name: string | null }
interface LogAura { ability: number; name?: string | null }
interface LogEvent { type: string; abilityGameID: number; sourceID?: number; targetID?: number }

/** Frasco activo al empezar el combate, según las auras del CombatantInfo. */
export function findFlask(auras: LogAura[]): Consumable | null {
  const known = auras.find(a => FLASKS[a.ability]);
  if (known) return { id: known.ability, ...FLASKS[known.ability] };
  const other = auras.find(a => /^(flask|phial)\b/i.test(a.name ?? ''));
  return other ? { id: other.ability, name: other.name!, icon: null } : null;
}

/**
 * Ids del reporte que parecen pociones y no están en `POTIONS`. Solo se mira el
 * nombre: hay habilidades con icono de poción que no lo son (Emergency Salve).
 */
export function unknownPotionIds(abilities: LogAbility[]): number[] {
  return abilities
    .filter(a => !POTIONS[a.gameID] && /\bpotion\b(?! cauldron)/i.test(a.name ?? ''))
    .map(a => a.gameID);
}

/**
 * Pociones de un jugador en el pull. La que se toma antes del pull no deja
 * evento de uso: se reconoce porque su efecto termina sin haber empezado.
 */
export function countPotions(
  playerId: number,
  casts: LogEvent[],
  buffs: LogEvent[],
  abilities: LogAbility[],
): UsedPotion[] {
  const used = new Map<number, UsedPotion>();
  const add = (id: number, prepull: number) => {
    const known = POTIONS[id];
    const potion = used.get(id) ?? {
      id,
      name: known?.name ?? abilities.find(a => a.gameID === id)?.name ?? `#${id}`,
      icon: known?.icon ?? null,
      itemId: known?.itemId,
      count: 0,
      prepull: 0,
    };
    potion.count++;
    potion.prepull += prepull;
    used.set(id, potion);
  };

  const started = new Set<number>();
  for (const e of buffs) {
    if (e.targetID !== playerId || started.has(e.abilityGameID)) continue;
    if (e.type === 'removebuff') add(e.abilityGameID, 1);
    started.add(e.abilityGameID);
  }
  for (const e of casts) {
    if (e.type === 'cast' && e.sourceID === playerId) add(e.abilityGameID, 0);
  }
  return [...used.values()];
}
