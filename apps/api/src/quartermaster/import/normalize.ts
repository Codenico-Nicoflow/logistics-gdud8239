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

/**
 * A company as the sheet and the app both name it. The sheet's tabs say `פלוגה א`, a battalion's own company may be
 * called just `א`: both are the same company, so the leading `פלוגה` is not part of what identifies it.
 */
export function companyKey(raw: string): string {
  return normalizeName(raw).replace(/^פלוגה\s+/, '');
}

/** The digits of a personal number, or null when nothing usable is there. */
export function normalizePersonalNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits === '' ? null : digits;
}
