import { companyKey, normalizeName } from './normalize';
import type { ParsedWorkbook } from './parse-workbook';

/** What the database already holds that the plan has to respect. Names are normalised on the way in. */
export type ImportState = {
  /** Every company by name. A list, not a map, so two companies with the same name are both seen rather than one hiding the other. */
  companies: readonly { name: string; code: string }[];
  /** item name (normalised) → existing item */
  items: ReadonlyMap<string, { id: string; stockQty: number; heldQty: number; sortOrder: number }>;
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
  /** An item that exists whose place in the list differs from the file's: the import moves it, and only that. */
  reorder: boolean;
};

export type PlannedLine = { item: string; quantity: number; note: string | null };

/** The last name of a רס"פ the import makes up when the file names none the app can find. It is changed to the real one afterwards. */
export const TEMP_RASAP_LAST = '(רס"פ זמני)';

/** A soldier the import would create to hold a block's equipment: a stand-in רס"פ, never a soldier of the roster proper. */
export type PlannedNewSoldier = {
  company: string;
  firstName: string;
  lastName: string;
  /** Only for a soldier made from a company tab, whose number and phone the sheet has; a stand-in has neither. */
  personalNumber?: string | null;
  phone?: string | null;
  /** `standIn`: made up to hold a block's equipment · `soldier`: a soldier of a company tab who is not in the app. */
  kind: 'standIn' | 'soldier';
};

export type PlannedSoldier = {
  company: string;
  name: string;
  soldierId: string | null;
  /** Set when he does not exist yet and the import would create him (see `createMissing`). */
  create: PlannedNewSoldier | null;
  /** Identifies a soldier to be created, so a רס"פ row can point at him before he has an id. */
  key: string | null;
  /** import: will get an opening form · has-equipment: already has forms, left alone · unmatched: not in the app */
  status: 'import' | 'has-equipment' | 'unmatched';
  lines: PlannedLine[];
};

export type PlannedRasap = {
  company: string;
  name: string | null;
  soldierId: string | null;
  /** The key of a soldier the import would create, when `soldierId` is not known yet. */
  soldierKey: string | null;
  willSet: boolean;
};

/** A company the file names that the app does not have, which the import would create. */
export type PlannedCompany = { key: string; name: string };

export type PlanOptions = {
  /** Create the companies and stand-in רס"פים the file needs and the app lacks, instead of leaving that equipment out. */
  createMissing: boolean;
  /** Create the soldiers of the company tabs who hold equipment and are not in the app, from the name, number and phone the sheet has. */
  createSoldiers?: boolean;
};

export type Problem = { level: 'blocking' | 'warning'; text: string };

export type ImportPlan = {
  items: PlannedItem[];
  soldiers: PlannedSoldier[];
  rasaps: PlannedRasap[];
  newCompanies: PlannedCompany[];
  problems: Problem[];
  totals: { itemsNew: number; itemsExisting: number; itemsReordered: number; companiesCreated: number; soldiersCreated: number; standInsCreated: number; soldiersImport: number; soldiersSkipped: number; soldiersUnmatched: number; units: number };
};

const full = (s: { firstName: string; lastName: string }): string => normalizeName(`${s.firstName} ${s.lastName}`);

type Found = { soldier: ImportState['soldiers'][number] | null; ambiguous: ImportState['soldiers'] };

/**
 * The soldier of a company a רס"פ's name points at: the full name, or a first name only one soldier has. More than one
 * match is not a guess to make: the caller is told who they were, so the file can name him in full.
 */
function findByName(candidates: ImportState['soldiers'], companyCode: string, name: string): Found {
  const inCompany = candidates.filter((s) => s.company === companyCode);
  const wanted = normalizeName(name);
  const exact = inCompany.filter((s) => full(s) === wanted);
  const hits = exact.length > 0 ? exact : inCompany.filter((s) => normalizeName(s.firstName) === wanted);
  return hits.length === 1 ? { soldier: hits[0] ?? null, ambiguous: [] } : { soldier: null, ambiguous: hits };
}

/** `שלמה אברמס` into a first and a last name; everything after the first word is the last name (`איתי דה רוס`). */
function splitName(full: string): { firstName: string; lastName: string } {
  const [first = full, ...rest] = normalizeName(full).split(' ');
  return { firstName: first, lastName: rest.join(' ') || first };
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
export function planImport(parsed: ParsedWorkbook, state: ImportState, options: PlanOptions = { createMissing: false }): ImportPlan {
  const problems: Problem[] = parsed.problems.map((text) => ({ level: 'warning', text }));
  const warn = (text: string): void => void problems.push({ level: 'warning', text });
  const block = (text: string): void => void problems.push({ level: 'blocking', text });

  // Companies by the key the sheet and the app share (see `companyKey`). Two companies that read the same cannot be told
  // apart by name, which is the app's data to tidy, so a tab or block that points at one is held back with that said.
  const companyCodes = new Map<string, string[]>();
  for (const { name, code } of state.companies) companyCodes.set(companyKey(name), [...(companyCodes.get(companyKey(name)) ?? []), code]);
  const appCompanies = [...new Set(state.companies.map((c) => c.name))].join(', ');
  const companyOf = (name: string, where: string, level: 'blocking' | 'warning'): string | null => {
    const codes = companyCodes.get(companyKey(name)) ?? [];
    if (codes.length === 1) return codes[0] ?? null;
    const text =
      codes.length === 0
        ? `${where}: אין באפליקציה פלוגה "${name}" (יש: ${appCompanies || 'אין פלוגות'}). יוצרים אותה במערכת ← פלוגות, או משנים את שם הטאב בקובץ`
        : `${where}: יש באפליקציה ${codes.length} פלוגות בשם "${name}". אי אפשר לדעת לאיזו הכוונה: מאחדים או משנים את שם אחת מהן במערכת ← פלוגות`;
    problems.push({ level, text });
    return null;
  };

  const byPn = new Map<string, ImportState['soldiers'][number]>();
  for (const s of state.soldiers) if (s.personalNumber) byPn.set(s.personalNumber, s);

  // ---- soldiers, from the company tabs
  const planned = new Map<string, PlannedSoldier>();
  const seenPn = new Set<string>();
  for (const tab of parsed.companyTabs) {
    const code = companyOf(tab.sheet, `הטאב "${tab.sheet}"`, 'blocking');
    if (!code) continue;
    for (const row of tab.soldiers) {
      const match = matchSoldier(state.soldiers, byPn, code, row.personalNumber, row.name);
      if (!match) {
        // A soldier with nothing on his row is simply on the list; only one with equipment is worth reporting.
        if (row.lines.length === 0) continue;
        if (options.createSoldiers) {
          // The sheet has his name, number and phone: he is made from them, and the preview lists every one.
          const { firstName, lastName } = splitName(row.name);
          const key = `new:${code}:${row.personalNumber ?? row.name}`;
          const existing = planned.get(key);
          planned.set(key, {
            company: code,
            name: row.name,
            soldierId: null,
            create: { company: code, firstName, lastName, personalNumber: row.personalNumber, phone: row.phone, kind: 'soldier' },
            key,
            status: 'import',
            lines: [...(existing?.lines ?? []), ...row.lines],
          });
          continue;
        }
        planned.set(`unmatched:${tab.sheet}:${row.row}`, { company: code, name: row.name, soldierId: null, create: null, key: null, status: 'unmatched', lines: row.lines });
        continue;
      }
      // A soldier on the list with nothing on his row has nothing to record.
      if (row.lines.length === 0) continue;
      if (row.personalNumber && seenPn.has(row.personalNumber)) warn(`${row.name} (מ.א ${row.personalNumber}) מופיע יותר מפעם אחת בקובץ: הכמויות חוברו`);
      if (row.personalNumber) seenPn.add(row.personalNumber);
      if (match.company !== code) warn(`${row.name}: בקובץ בטאב "${tab.sheet}", באפליקציה בפלוגה אחרת. נרשם לפי מ.א`);
      const existing = planned.get(match.id);
      const lines = [...(existing?.lines ?? []), ...row.lines];
      planned.set(match.id, { company: match.company, name: row.name, soldierId: match.id, create: null, key: null, status: match.hasForm ? 'has-equipment' : 'import', lines });
    }
  }

  // ---- the רס"פים. A company may have several; the block is one ledger for the company, so its equipment goes on the
  // name of the first one written, and the others are named too and can be given equipment on a form.
  //
  // With `createMissing`, a block the app cannot place is not left out: the company is created if it is missing, and a
  // stand-in רס"פ is created for a name that matches no soldier (or several), or for a block that names none, so that
  // equipment is counted in the totals from the start. The stand-in is named as the sheet names him with `TEMP_RASAP_LAST`
  // after it, to be renamed to the real person later. The preview lists everything that would be created.
  const rasaps: PlannedRasap[] = [];
  const newCompanies = new Map<string, PlannedCompany>();
  const standIn = (companyToken: string, companyLabel: string, name: string | null): PlannedNewSoldier => ({
    company: companyToken,
    firstName: name ?? 'רס"פ',
    lastName: name ? TEMP_RASAP_LAST : companyLabel,
    kind: 'standIn',
  });
  for (const b of parsed.rasapBlocks) {
    let code = companyOf(b.company, `בלוק הרס"פים "${b.title}"`, 'warning');
    if (!code && options.createMissing && (companyCodes.get(companyKey(b.company)) ?? []).length === 0) {
      // The company does not exist in the app: it would be created, and the block moves into it.
      const key = companyKey(b.company);
      newCompanies.set(key, newCompanies.get(key) ?? { key, name: b.company });
      code = `new:${key}`;
      // `companyOf` already said it is missing; with creation that is no longer a warning to act on.
      const said = problems.findIndex((p) => p.text.startsWith(`בלוק הרס"פים "${b.title}"`));
      if (said >= 0) problems.splice(said, 1);
    }
    if (!code) continue;
    const already = state.rasaps.get(code) ?? new Set<string>();
    const found = (name: string | null) =>
      state.soldiers.find((x) => x.company === code && x.firstName === (name ?? 'רס"פ') && x.lastName === (name ? TEMP_RASAP_LAST : b.company));

    // A holder is either a soldier who exists or a stand-in the import would create.
    type Holder = { id: string } | { key: string; create: PlannedNewSoldier };
    const names: (string | null)[] = b.rasapNames.length > 0 ? b.rasapNames : [null];
    let holder: Holder | null = null;
    for (const name of names) {
      const { soldier: matched, ambiguous } = name ? findByName(state.soldiers, code, name) : { soldier: null, ambiguous: [] };
      // A stand-in made by an earlier import is the answer for the same block again, never a second one.
      const soldier = matched ?? found(name);
      if (soldier) {
        rasaps.push({ company: code, name, soldierId: soldier.id, soldierKey: null, willSet: !already.has(soldier.id) });
        holder ??= { id: soldier.id };
        continue;
      }
      if (options.createMissing) {
        const create = standIn(code, b.company, name);
        const key = `new:${code}:${create.firstName}:${create.lastName}`;
        rasaps.push({ company: code, name, soldierId: null, soldierKey: key, willSet: true });
        holder ??= { key, create };
        continue;
      }
      if (name === null) {
        if (b.lines.length > 0) warn(`${b.company}: יש ציוד ברס"פים אך לא נכתב שם רס"פ, ולכן לא יובא (${b.lines.length} שורות)`);
        rasaps.push({ company: code, name: null, soldierId: null, soldierKey: null, willSet: false });
        continue;
      }
      warn(
        ambiguous.length > 1
          ? `${b.company}: "${name}" יכול להיות כמה חיילים בפלוגה (${ambiguous.map(full).join(', ')}), ולכן לא הוגדר רס"פ. כותבים את השם המלא בקובץ ומייבאים שוב`
          : `${b.company}: הרס"פ "${name}" לא נמצא בין חיילי הפלוגה, ולכן לא הוגדר. מוסיפים אותו כחייל ומייבאים שוב`,
      );
      rasaps.push({ company: code, name, soldierId: null, soldierKey: null, willSet: false });
    }
    if (b.rasapNames.length > 1 && holder && b.lines.length > 0) {
      warn(`${b.company}: יש כמה רס"פים (${b.rasapNames.join(', ')}). ציוד הבלוק נרשם על שם הראשון שנמצא, ואפשר לחלק בין הרס"פים בניפוק והחזרה`);
    }
    if (!holder) {
      if (b.lines.length > 0 && b.rasapNames.length > 0) warn(`${b.company}: ${b.lines.length} שורות ציוד של הרס"פים לא יובאו, כי אף רס"פ לא נמצא`);
      continue;
    }
    if ('key' in holder) {
      // A stand-in: his own entry, carrying the block's equipment. Another block of the same company with the same
      // name would reach the same key and share him.
      const existing = planned.get(holder.key);
      planned.set(holder.key, {
        company: holder.create.company,
        name: `${holder.create.firstName} ${holder.create.lastName}`,
        soldierId: null,
        create: holder.create,
        key: holder.key,
        status: 'import',
        lines: [...(existing?.lines ?? []), ...b.lines],
      });
      continue;
    }
    const soldier = state.soldiers.find((x) => x.id === holder.id);
    if (!soldier) continue;
    const existing = planned.get(soldier.id);
    planned.set(soldier.id, {
      company: soldier.company,
      name: existing?.name ?? full(soldier),
      soldierId: soldier.id,
      create: null,
      key: null,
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
      items.push({ name, stock: existing.stockQty, isNew: false, showInGrid: inGrid.has(name), existingId: existing.id, sortOrder, reorder: existing.sortOrder !== sortOrder });
      continue;
    }
    const fromSheet = sheetStock.get(name) ?? null;
    if (fromSheet !== null && fromSheet < held) warn(`"${name}": מצבה בקובץ (${fromSheet}) נמוכה ממה שמנופק בו (${held}). המצבה הוגדרה ${held}`);
    items.push({ name, stock: Math.max(fromSheet ?? 0, held), isNew: true, showInGrid: inGrid.has(name), existingId: null, sortOrder, reorder: false });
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
    newCompanies: [...newCompanies.values()],
    problems,
    totals: {
      itemsNew: items.filter((i) => i.isNew).length,
      itemsExisting: items.filter((i) => !i.isNew).length,
      itemsReordered: items.filter((i) => i.reorder).length,
      companiesCreated: newCompanies.size,
      soldiersCreated: soldiers.filter((x) => x.create !== null).length,
      standInsCreated: soldiers.filter((x) => x.create?.kind === 'standIn').length,
      soldiersImport: soldiers.filter((s) => s.status === 'import' && s.lines.length > 0).length,
      soldiersSkipped: skipped.length,
      soldiersUnmatched: unmatched.length,
      units: [...importedHeld.values()].reduce((a, b) => a + b, 0),
    },
  };
}
