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

/** A soldier as the both-worlds view draws him: once, with what he holds in each world (null: nothing there). */
export type MergedSoldier = OpenHoldingSoldier & { byWorld: { armory: OpenHoldingSoldier | null; quartermaster: OpenHoldingSoldier | null } };

/**
 * The soldiers of both worlds joined by id, from two separate reads (the worlds never meet on the server). The search
 * runs on each world's own list, so a hit in one world shows him with what he holds in the other as well.
 */
export function mergeWorlds(armory: OpenHoldingSoldier[], quartermaster: OpenHoldingSoldier[], allArmory: OpenHoldingSoldier[], allQuartermaster: OpenHoldingSoldier[]): MergedSoldier[] {
  const ids = new Set([...armory, ...quartermaster].map((s) => s.id));
  const pick = (list: OpenHoldingSoldier[], id: string): OpenHoldingSoldier | null => list.find((s) => s.id === id) ?? null;
  const out: MergedSoldier[] = [];
  for (const id of ids) {
    const a = pick(allArmory, id);
    const q = pick(allQuartermaster, id);
    const shell = a ?? q;
    if (!shell) continue;
    out.push({
      ...shell,
      outstanding: (a?.outstanding ?? 0) + (q?.outstanding ?? 0),
      stored: (a?.stored ?? 0) + (q?.stored ?? 0),
      byWorld: { armory: a, quartermaster: q },
    });
  }
  return out.sort((x, y) => x.name.localeCompare(y.name, 'he'));
}
