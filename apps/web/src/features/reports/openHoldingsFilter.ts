import { normalizeSearch } from '../../lib/search';
import type { OpenHoldingSoldier } from '../../lib/types';

/**
 * The soldiers still worth showing once the person has typed something or tapped an item in the totals. With an item
 * picked, a soldier keeps only that item's lines: the question being asked is "who has this", not "what else".
 */
export function filterSoldiers(soldiers: OpenHoldingSoldier[], query: string, itemId: string | null): OpenHoldingSoldier[] {
  const q = normalizeSearch(query);
  const out: OpenHoldingSoldier[] = [];
  for (const s of soldiers) {
    const lines = itemId ? s.lines.filter((l) => l.itemId === itemId) : s.lines;
    if (lines.length === 0) continue;
    const who = `${s.name} ${s.personalNumber ?? ''}`.toLowerCase();
    const matchingLines = q ? lines.filter((l) => l.item.toLowerCase().includes(q) || (l.serial ?? '').toLowerCase().includes(q)) : lines;
    // A name or personal number match shows everything he holds; an item or מסד match shows just those lines.
    if (q && !who.includes(q) && matchingLines.length === 0) continue;
    const shown = q && !who.includes(q) ? matchingLines : lines;
    out.push({
      ...s,
      lines: shown,
      outstanding: shown.reduce((n, l) => n + l.outstanding, 0),
      stored: shown.reduce((n, l) => n + l.stored, 0),
    });
  }
  return out;
}
