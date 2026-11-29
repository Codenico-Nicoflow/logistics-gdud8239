/**
 * A name as the sheets and the catalog both see it: straight quotes, single spaces, no padding. The sheet writes
 * `קסדה ב'` one way in one tab and `קסדה ב׳` in another; they are the same item.
 */
export function normalizeName(raw: string): string {
  return raw
    .replace(/[׳’‘`]/g, "'")
    .replace(/[״“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The digits of a personal number, or null when nothing usable is there. */
export function normalizePersonalNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits === '' ? null : digits;
}
