/**
 * Perfiles de rotación por spec.
 *
 * Aquí está —a propósito— lo único que sabe de una spec concreta. El motor
 * (`utils/rotationWindows`) no conoce ni Pillar of Frost ni Obliterate: recibe
 * un perfil y cuenta. Añadir Unholy, Fuego o Arcano es añadir una entrada a
 * esta lista, no tocar código.
 *
 * Por qué no se puede hacer agnóstico del todo: una rotación *es* específica de
 * la spec. No existe «la ventana de burst» universal; hay que decir cuál es el
 * aura que la define. Lo que sí es genérico es todo lo demás, y por eso el
 * perfil se queda en cuatro listas de nombres.
 *
 * Los nombres se cruzan con `masterData.abilities` de WarcraftLogs, que los
 * devuelve en inglés sea cual sea el idioma del cliente que subió el log.
 */

/**
 * Cooldown de dos tiempos: se lanza una vez para activarlo, deja un aura
 * mientras está «cargado», y hay que **volver a lanzar el mismo botón** para
 * soltarlo. En el log aparecen dos casts del mismo hechizo separados por unos
 * segundos, así que contarlos a pelo da el doble de usos de los reales.
 */
export interface TwoStageCooldown {
  /** Nombre del hechizo, igual en la activación y en el disparo. */
  cast: string;
  /** Aura que está arriba entre los dos casts. */
  heldAura: string;
  /** Qué significa la espera, para poder explicarla en pantalla. */
  holdLabel: string;
}

export interface RotationProfile {
  className: string;
  specName: string;
  /** Aura que delimita la ventana que se analiza. */
  window: { aura: string; label: string };
  /** Procs cuyo consumo (removebuff) se cuenta dentro de la ventana. */
  procs: string[];
  twoStage: TwoStageCooldown[];
  /** Golpes que encabezan la tabla; el resto se cuenta igual, debajo. */
  highlight: string[];
}

export const ROTATION_PROFILES: RotationProfile[] = [
  {
    className: 'DeathKnight',
    specName: 'Frost',
    window: { aura: 'Pillar of Frost', label: 'Pillar of Frost' },
    procs: ['Rime', 'Killing Machine'],
    twoStage: [
      {
        cast: "Frostwyrm's Fury",
        // El primer cast invoca al dragón y deja este aura; el segundo lo
        // suelta y la quita. Verificado en los parses del Top 20: siempre dos
        // casts, con el aura justo entre medias.
        heldAura: 'Chosen of Frostbrood',
        holdLabel: 'dragón arriba',
      },
    ],
    highlight: ['Obliterate', 'Frost Strike', 'Howling Blast', 'Exterminate', 'Glacial Advance'],
  },
];

export function profileFor(className: string, specName: string): RotationProfile | null {
  return (
    ROTATION_PROFILES.find(p => p.className === className && p.specName === specName) ?? null
  );
}

/** Todas las auras que hay que pedirle a la API para un perfil. */
export function aurasOf(profile: RotationProfile): string[] {
  return [
    profile.window.aura,
    ...profile.procs,
    ...profile.twoStage.map(t => t.heldAura),
  ];
}
