// Spec registry — single source of truth for which class/spec combos are
// supported. Add a spec by implementing a SpecModule and registering it here.
import type { SpecModule, SpecRole } from './types';
import { unholyDkModule } from './unholy-dk';
import { demonologyWarlockModule } from './demonology-warlock';

const SPEC_MODULES: SpecModule[] = [
  unholyDkModule,
  demonologyWarlockModule,
  // Future: afflictionWarlockModule, ...
];

/** Resolve the spec module for a class/spec, or null if unsupported. */
export function getSpecModule(
  className: string | null | undefined,
  specName: string | null | undefined,
): SpecModule | null {
  if (!className || !specName) return null;
  return (
    SPEC_MODULES.find((m) => m.className === className && m.specName === specName) ?? null
  );
}

/** Whether a class/spec has analyzer support. */
export function isSupportedSpec(
  className: string | null | undefined,
  specName: string | null | undefined,
): boolean {
  return getSpecModule(className, specName) !== null;
}

/** Rol de un spec, con 'dps' como valor por defecto para módulos que no lo declaran. */
export function getSpecRole(specModule: SpecModule | null | undefined): SpecRole {
  return specModule?.role ?? 'dps';
}

/** Métrica de ranking de WCL que corresponde a un rol. */
export function rankingMetricForRole(role: SpecRole): 'dps' | 'hps' {
  return role === 'healer' ? 'hps' : 'dps';
}

export type { SpecModule, SpecMetrics, SpecRole } from './types';
