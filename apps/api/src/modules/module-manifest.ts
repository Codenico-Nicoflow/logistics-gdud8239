/**
 * The optional parts of the product. Everything not listed here is core and always on: soldiers, the
 * catalog, ניפוק and signatures, counts, movements, reports, users, companies.
 *
 * A battalion's super admin switches these on and off. The manifest is the one place that says what
 * depends on what, so a switch can never leave a module running without something it needs.
 */
export const MODULE_IDS = ['companySplit', 'attendance', 'kits', 'quartermaster'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export type ModuleManifest = Record<ModuleId, { requires: readonly ModuleId[] }>;

/** None of today's modules needs another one; the field exists so the first that does cannot be forgotten. */
export const MODULE_MANIFEST: ModuleManifest = {
  companySplit: { requires: [] },
  attendance: { requires: [] },
  kits: { requires: [] },
  quartermaster: { requires: [] },
};

/**
 * What a battalion gets when it has no stored row for a module. Everything that predates the switches is ON, so
 * a battalion that existed before them keeps what it had. אפסנאות is the exception on purpose: it changes how
 * the armory behaves (a return can be blocked), so it stays OFF until the platform operator turns it on for a
 * battalion that is ready for it.
 */
export const MODULE_DEFAULT_ON: Readonly<Record<ModuleId, boolean>> = {
  companySplit: true,
  attendance: true,
  kits: true,
  quartermaster: false,
};

/** The module's state given its stored value, or `undefined` when the battalion has never set it. */
export function moduleIsOn(id: ModuleId, stored: string | undefined): boolean {
  if (stored === undefined) return MODULE_DEFAULT_ON[id];
  return stored === 'true';
}

export type ModuleState = Record<ModuleId, boolean>;

export function isModuleId(value: string): value is ModuleId {
  return (MODULE_IDS as readonly string[]).includes(value);
}

/** Why the switch is refused, in Hebrew for the admin, or null when it is allowed. */
export function toggleRefusal(
  manifest: ModuleManifest,
  state: ModuleState,
  id: ModuleId,
  on: boolean,
  nameOf: (id: ModuleId) => string,
): string | null {
  if (on) {
    const missing = manifest[id].requires.filter((dep) => !state[dep]);
    if (missing.length > 0) return `כדי להפעיל את ${nameOf(id)} יש להפעיל קודם: ${missing.map(nameOf).join(', ')}`;
    return null;
  }
  const dependants = MODULE_IDS.filter((other) => other !== id && state[other] && manifest[other].requires.includes(id));
  if (dependants.length > 0) return `לא ניתן לכבות את ${nameOf(id)}: ${dependants.map(nameOf).join(', ')} תלוי בו`;
  return null;
}
