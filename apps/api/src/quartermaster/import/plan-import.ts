import { normalizeName } from './normalize';
import type { ParsedWorkbook } from './parse-workbook';

/** What the database already holds that the plan has to respect. Names are normalised on the way in. */
export type ImportState = {
  /** company name (normalised) → company code */
  companies: ReadonlyMap<string, string>;
  /** item name (normalised) → existing item */
  items: ReadonlyMap<string, { id: string; stockQty: number; heldQty: number }>;
  soldiers: readonly { id: string; firstName: string; lastName: string; personalNumber: string | null; company: string; hasForm: boolean }[];
  /** company code → the soldiers already named a רס"פ of it */
  rasaps: ReadonlyMap<string, ReadonlySet<string>>;
};

export type PlannedItem = {
  name: string;
  /** מצבה the new item starts with; unused for an existing item, whose stock is never changed. */
  stock: number;
  isNew: boolean;
  showInGrid: boolean;
  existingId: string | null;
  /** Its place in the file: the summary's rows in order, then what only a company tab or the רס"פים list. Counting follows it. */
  sortOrder: number;
};

export type PlannedLine = { item: string; quantity: number; note: string | null };

export type PlannedSoldier = {
  company: string;
  name: string;
  soldierId: string | null;
  /** import: will get an opening form · has-equipment: already has forms, left alone · unmatched: not in the app */
  status: 'import' | 'has-equipment' | 'unmatched';
  lines: PlannedLine[];
};

export type PlannedRasap = { company: string; name: string | null; soldierId: string | null; willSet: boolean };

export type Problem = { level: 'blocking' | 'warning'; text: string };

export type ImportPlan = {
  items: PlannedItem[];
  soldiers: PlannedSoldier[];
  rasaps: PlannedRasap[];
  problems: Problem[];
  totals: { itemsNew: number; itemsExisting: number; soldiersImport: number; soldiersSkipped: number; soldiersUnmatched: number; units: number };
};

const full = (s: { firstName: string; lastName: string }): string => normalizeName(`${s.firstName} ${s.lastName}`);

/** The soldier of a company a רס"פ's name points at: the full name, or a first name only one soldier has. */
function findByName(candidates: ImportState['soldiers'], companyCode: string, name: string): ImportState['soldiers'][number] | null {
  const inCompany = candidates.filter((s) => s.company === companyCode);
  const wanted = normalizeName(name);
  const exact = inCompany.filter((s) => full(s) === wanted);
  if (exact.length === 1) return exact[0] ?? null;
  if (exact.length > 1) return null;
  const byFirst = inCompany.filter((s) => normalizeName(s.firstName) === wanted);
  return byFirst.length === 1 ? (byFirst[0] ?? null) : null;
}

/** By personal number when the row has one, otherwise by the exact full name within the company, if that is unambiguous. */
function matchSoldier(
  soldiers: ImportState['soldiers'],
  byPn: ReadonlyMap<string, ImportState['soldiers'][number]>,
  company: string,
  personalNumber: string | null,
  name: string,
): ImportState['soldiers'][number] | null {
  if (personalNumber) return byPn.get(personalNumber) ?? null;
  const hits = soldiers.filter((s) => s.company === company && full(s) === name);
  return hits.length === 1 ? (hits[0] ?? null) : null;
}

/**
 * Decides what an import would do, without doing it. The rules keep it safe to run twice and impossible to damage what
 * was signed: an existing item keeps its stock, a soldier who already has a form is left alone, a soldier who is not in
 * the app is reported (שלישות adds soldiers, not this), and anything that cannot be reconciled blocks the import.
 */
export function planImport(parsed: ParsedWorkbook, state: ImportState): ImportPlan {
  const problems: Problem[] = parsed.problems.map((text) => ({ level: 'warning', text }));
  const warn = (text: string): void => void problems.push({ level: 'warning', text });
  const block = (text: string): void => void problems.push({ level: 'blocking', text });

  const byPn = new Map<string, ImportState['soldiers'][number]>();
  for (const s of state.soldiers) if (s.personalNumber) byPn.set(s.personalNumber, s);

  // ---- soldiers, from the company tabs
  const planned = new Map<string, PlannedSoldier>();
  const seenPn = new Set<string>();
  for (const tab of parsed.companyTabs) {
    const code = state.companies.get(normalizeName(tab.sheet));
    if (!code) {
      block(`הטאב "${tab.sheet}": אין פלוגה בשם הזה באפליקציה. יוצרים אותה במערכת ← פלוגות או משנים את שם הטאב`);
      continue;
    }
    for (const row of tab.soldiers) {
      const match = matchSoldier(state.soldiers, byPn, code, row.personalNumber, row.name);
      if (!match) {
        // A soldier with nothing on his row is simply on the list; only one with equipment is worth reporting.
        if (row.lines.length > 0) {
          planned.set(`unmatched:${tab.sheet}:${row.row}`, { company: code, name: row.name, soldierId: null, status: 'unmatched', lines: row.lines });
        }
        continue;
      }
      // A soldier on the list with nothing on his row has nothing to record.
      if (row.lines.length === 0) continue;
      if (row.personalNumber && seenPn.has(row.personalNumber)) warn(`${row.name} (מ.א ${row.personalNumber}) מופיע יותר מפעם אחת בקובץ: הכמויות חוברו`);
      if (row.personalNumber) seenPn.add(row.personalNumber);
      if (match.company !== code) warn(`${row.name}: בקובץ בטאב "${tab.sheet}", באפליקציה בפלוגה אחרת. נרשם לפי מ.א`);
      const existing = planned.get(match.id);
      const lines = [...(existing?.lines ?? []), ...row.lines];
      planned.set(match.id, { company: match.company, name: row.name, soldierId: match.id, status: match.hasForm ? 'has-equipment' : 'import', lines });
    }
  }

  // ---- the רס"פים. A company may have several; the block is one ledger for the company, so its equipment goes on the
  // name of the first one written, and the others are named too and can be given equipment on a form.
  const rasaps: PlannedRasap[] = [];
  for (const b of parsed.rasapBlocks) {
    const code = state.companies.get(normalizeName(b.company));
    if (!code) {
      warn(`בלוק הרס"פים "${b.title}": אין פלוגה בשם "${b.company}" באפליקציה. הציוד שלו לא יובא`);
      continue;
    }
    if (b.rasapNames.length === 0) {
      if (b.lines.length > 0) warn(`${b.company}: יש ציוד ברס"פים אך לא נכתב שם רס"פ, ולכן לא יובא (${b.lines.length} שורות)`);
      rasaps.push({ company: code, name: null, soldierId: null, willSet: false });
      continue;
    }
    const already = state.rasaps.get(code) ?? new Set<string>();
    let holder: string | null = null;
    for (const name of b.rasapNames) {
      const soldier = findByName(state.soldiers, code, name);
      if (!soldier) {
        warn(`${b.company}: הרס"פ "${name}" לא נמצא (או לא חד-משמעי) בין חיילי הפלוגה, ולכן לא הוגדר. מוסיפים אותו כחייל ומייבאים שוב`);
        rasaps.push({ company: code, name, soldierId: null, willSet: false });
        continue;
      }
      rasaps.push({ company: code, name, soldierId: soldier.id, willSet: !already.has(soldier.id) });
      holder ??= soldier.id;
    }
    if (b.rasapNames.length > 1 && holder && b.lines.length > 0) {
      warn(`${b.company}: יש כמה רס"פים (${b.rasapNames.join(', ')}). ציוד הבלוק נרשם על שם הראשון שנמצא, ואפשר לחלק בין הרס"פים בניפוק והחזרה`);
    }
    if (!holder) {
      if (b.lines.length > 0) warn(`${b.company}: ${b.lines.length} שורות ציוד של הרס"פים לא יובאו, כי אף רס"פ לא נמצא`);
      continue;
    }
    const soldier = state.soldiers.find((x) => x.id === holder);
    if (!soldier) continue;
    const existing = planned.get(soldier.id);
    planned.set(soldier.id, {
      company: soldier.company,
      name: existing?.name ?? full(soldier),
      soldierId: soldier.id,
      status: soldier.hasForm ? 'has-equipment' : 'import',
      lines: [...(existing?.lines ?? []), ...b.lines],
    });
  }

  // ---- merge repeated items inside one soldier's list
  for (const s of planned.values()) {
    const merged = new Map<string, PlannedLine>();
    for (const l of s.lines) {
      const prev = merged.get(l.item);
      merged.set(l.item, { item: l.item, quantity: (prev?.quantity ?? 0) + l.quantity, note: [prev?.note, l.note].filter(Boolean).join(' · ') || null });
    }
    s.lines = [...merged.values()];
  }
  const soldiers = [...planned.values()];

  // ---- the catalog: everything the file names, with a stock that covers what it hands out
  const inGrid = new Set(parsed.companyTabs.flatMap((t) => t.columns));
  const names = new Set<string>([...parsed.summary.map((s) => s.name), ...inGrid, ...parsed.rasapBlocks.flatMap((b) => b.lines.map((l) => l.item))]);
  const sheetStock = new Map(parsed.summary.map((s) => [s.name, s.stock]));
  const importedHeld = new Map<string, number>();
  for (const s of soldiers) if (s.status === 'import') for (const l of s.lines) importedHeld.set(l.item, (importedHeld.get(l.item) ?? 0) + l.quantity);

  const items: PlannedItem[] = [];
  // In the order the file has them, not alphabetical: whoever counts the shelf walks it in that order.
  for (const [position, name] of [...names].entries()) {
    const sortOrder = (position + 1) * 10;
    const existing = state.items.get(name);
    const held = importedHeld.get(name) ?? 0;
    if (existing) {
      const available = existing.stockQty - existing.heldQty;
      if (held > available) {
        block(`"${name}": הקובץ מנפק ${held} אך באפליקציה פנויים ${Math.max(available, 0)} (מצבה ${existing.stockQty}, מנופק ${existing.heldQty}). קולטים את ההפרש בקטלוג ומייבאים שוב`);
      }
      items.push({ name, stock: existing.stockQty, isNew: false, showInGrid: inGrid.has(name), existingId: existing.id, sortOrder });
      continue;
    }
    const fromSheet = sheetStock.get(name) ?? null;
    if (fromSheet !== null && fromSheet < held) warn(`"${name}": מצבה בקובץ (${fromSheet}) נמוכה ממה שמנופק בו (${held}). המצבה הוגדרה ${held}`);
    items.push({ name, stock: Math.max(fromSheet ?? 0, held), isNew: true, showInGrid: inGrid.has(name), existingId: null, sortOrder });
  }

  // ---- what the person should know before saying yes
  const unmatched = soldiers.filter((s) => s.status === 'unmatched');
  if (unmatched.length > 0) {
    warn(`${unmatched.length} חיילים עם ציוד בקובץ לא נמצאו באפליקציה (לפי מ.א או שם) ולכן לא יובאו: ${unmatched.slice(0, 8).map((s) => s.name).join(', ')}${unmatched.length > 8 ? '…' : ''}. מוסיפים אותם ב"חיילים" ומייבאים שוב`);
  }
  const skipped = soldiers.filter((s) => s.status === 'has-equipment');
  if (skipped.length > 0) warn(`${skipped.length} חיילים כבר עם טפסי אפסנאות באפליקציה ולכן נשארו כפי שהם`);

  return {
    items,
    soldiers,
    rasaps,
    problems,
    totals: {
      itemsNew: items.filter((i) => i.isNew).length,
      itemsExisting: items.filter((i) => !i.isNew).length,
      soldiersImport: soldiers.filter((s) => s.status === 'import' && s.lines.length > 0).length,
      soldiersSkipped: skipped.length,
      soldiersUnmatched: unmatched.length,
      units: [...importedHeld.values()].reduce((a, b) => a + b, 0),
    },
  };
}
