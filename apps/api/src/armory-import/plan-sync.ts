import { companyKey, normalizeName } from '../quartermaster/import/normalize';
import type { SheetRow } from './parse-sheet';

/** What the armory holds right now that the plan compares the file against. Plain data: the plan never reads the database. */
export type OpenSignature = {
  id: string;
  soldierId: string;
  itemId: string;
  itemInstanceId: string | null;
  serial: string | null;
  quantity: number;
  /** Units of this signature sitting in אפסון: they stay on the soldier's name. */
  stored: number;
  receiptNo: string | null;
  signedAt: Date;
};

export type SyncState = {
  companies: { code: string; name: string }[];
  items: { id: string; name: string; aliases: string[]; isSerialized: boolean }[];
  soldiers: { id: string; firstName: string; lastName: string; personalNumber: string | null; company: string; isActive: boolean; receiptNo?: string | null }[];
  instances: { id: string; itemId: string; serial: string; status: string }[];
  open: OpenSignature[];
  /** When the last import ran: a signature made in the app after it is the app's own work, not the file's. */
  lastImportAt: Date | null;
  /** Items a previous import handed out, so the file stays the truth for them even when they vanish from it. */
  importedItemIds: string[];
  /** Problems already on the דרוש טיפול list (open) and ones a person already settled (never raised again). */
  openIssues: { id: string; key: string }[];
  resolvedIssueKeys: string[];
};

export type SyncOptions = { createSoldiers: boolean };

export type SoldierRef = { id: string } | { key: string };

export type NewSoldierOp = { key: string; firstName: string; lastName: string; company: string; personalNumber: string | null; phone: string | null; receiptNo: string | null };
export type ReturnOp = { signatureId: string; quantity: number };
export type AddOp = {
  soldier: SoldierRef;
  itemId: string;
  serial: string | null;
  newInstance: boolean;
  quantity: number;
  receiptNo: string | null;
  notes: string | null;
  rowNumber: number;
  /** A מסד item with no מסד in the file: imported and flagged for "דרוש טיפול" rather than refused. */
  flagged: boolean;
  raw: string;
};
export type ReceiptOp = { signatureId: string; receiptNo: string };
/** Something the file could not settle, handed to the דרוש טיפול screen to be decided by a person. */
export type IssueOp = {
  kind: 'UNKNOWN_ITEM' | 'DUPLICATE_SERIAL';
  rowNumber: number;
  /** `item | serial | soldier | company`, without the row number, so the same problem has the same text in every file. */
  raw: string;
  detail: string;
  soldier: SoldierRef;
  itemId: string | null;
  serial: string | null;
  receiptNo: string | null;
};

/** Identity of a problem across uploads: the row number moves when the file is edited, so it is not part of it. */
export function issueKey(p: { kind: string; soldier: string; itemId: string | null; serial: string | null; raw: string }): string {
  return [p.kind, p.soldier, p.itemId ?? '', p.serial ?? '', p.raw].join('|');
}

/** Everything the commit will write. The fingerprint of this is what ties a commit to the preview a person saw. */
export type SyncOps = { newSoldiers: NewSoldierOp[]; returns: ReturnOp[]; adds: AddOp[]; receipts: ReceiptOp[]; issues: IssueOp[]; closeIssues: string[] };

export type ChangeLine = { item: string; serial: string | null; quantity: number; note?: string };
export type SoldierChange = {
  name: string;
  company: string;
  status: 'new' | 'existing' | 'not-in-file';
  adds: ChangeLine[];
  returns: ChangeLine[];
  receipts: number;
};
export type SyncProblem = { level: 'blocking' | 'warning'; text: string };

export type SyncPlan = {
  sheetName: string;
  totals: {
    rows: number;
    skippedRows: number;
    soldiersInFile: number;
    soldiersNew: number;
    soldiersChanged: number;
    adds: number;
    returns: number;
    receipts: number;
    unchanged: number;
    flagged: number;
  };
  changes: SoldierChange[];
  unknownItems: { name: string; rows: number }[];
  unmatchedSoldiers: { name: string; company: string; rows: number }[];
  problems: SyncProblem[];
  /** Units the file would take back out of the armory, and how many the file's items hold now: the size of the risk. */
  returnShare: { units: number; ofUnits: number };
  /** A sync that takes back a large share of what is held must be confirmed by typing a word. */
  needsPhrase: boolean;
  /** Without a receipt column the file cannot update receipt numbers: said in the preview. */
  hasReceiptColumn: boolean;
  /** Problems the file leaves for the דרוש טיפול screen: how many it has, how many are new, how many it no longer has. */
  review: { total: number; added: number; closed: number };
};

const PHRASE_MIN_UNITS = 20;
const PHRASE_SHARE = 0.2;
/** More than this share of the rows naming an item the catalog lacks means the wrong file, not a few typos. */
const UNKNOWN_SHARE_BLOCK = 0.3;

type Want = { rows: SheetRow[]; ref: SoldierRef; name: string; company: string; serials: Map<string, SheetRow>; plain: Map<string, SheetRow[]> };

export function planSync(inputRows: SheetRow[], state: SyncState, options: SyncOptions, meta: { sheetName: string; hasReceiptColumn: boolean }): { plan: SyncPlan; ops: SyncOps } {
  let rows = inputRows;
  const problems: SyncProblem[] = [];
  const warn = (text: string): void => void problems.push({ level: 'warning', text });

  const itemByName = new Map<string, SyncState['items'][number]>();
  for (const item of state.items) {
    itemByName.set(normalizeName(item.name), item);
    for (const alias of item.aliases) if (!itemByName.has(normalizeName(alias))) itemByName.set(normalizeName(alias), item);
  }
  const itemById = new Map(state.items.map((i) => [i.id, i]));

  const companyByKey = new Map<string, string | null>();
  for (const c of state.companies) {
    const key = companyKey(c.name);
    // Two companies reading the same cannot be told apart by the sheet: never guess.
    companyByKey.set(key, companyByKey.has(key) ? null : c.code);
  }

  const byPn = new Map<string, SyncState['soldiers'][number]>();
  const byName = new Map<string, SyncState['soldiers'][number][]>();
  for (const s of state.soldiers) {
    if (s.personalNumber) byPn.set(s.personalNumber.replace(/\D/g, ''), s);
    const k = `${normalizeName(s.firstName)}|${normalizeName(s.lastName)}|${s.company}`;
    byName.set(k, [...(byName.get(k) ?? []), s]);
  }
  const soldierById = new Map(state.soldiers.map((s) => [s.id, s]));
  // A soldier's receipt number is unique inside his company (a database rule): a new soldier gets the file's only while free.
  const takenReceipts = new Set(state.soldiers.flatMap((s) => (s.receiptNo ? [`${s.company}|${s.receiptNo}`] : [])));

  // A row with no מ.א. for a person the file gives a מ.א. elsewhere (same name, same company, one number only) is that
  // person: otherwise a new soldier would be created twice, once with the number and once without.
  const numbersOf = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.personalNumber) {
      const k = `${r.firstName}|${r.lastName}|${companyKey(r.company)}`;
      numbersOf.set(k, new Set([...(numbersOf.get(k) ?? []), r.personalNumber]));
    }
  }
  rows = rows.map((r) => {
    if (r.personalNumber) return r;
    const numbers = numbersOf.get(`${r.firstName}|${r.lastName}|${companyKey(r.company)}`);
    const only = numbers && numbers.size === 1 ? [...numbers][0] : undefined;
    return only ? { ...r, personalNumber: only } : r;
  });

  const unknown = new Map<string, number>();
  const unmatched = new Map<string, { name: string; company: string; rows: number }>();
  const wants = new Map<string, Want>();
  const newSoldiers = new Map<string, NewSoldierOp>();
  let skipped = 0;
  const claimed = new Map<string, string>(); // itemId|serial -> soldier key
  const conflicted = new Set<string>(); // itemId|serial listed for two different soldiers
  const conflictClaims = new Map<string, { key: string; row: SheetRow }[]>();
  const inactiveWarned = new Set<string>();
  // Every item a usable row names, even if its serial was then held back: the file still speaks for that item.
  const seenItems = new Set<string>();
  const issues: IssueOp[] = [];

  for (const row of rows) {
    const label = `שורה ${row.rowNumber}`;
    const item = row.itemName ? itemByName.get(row.itemName) : undefined;
    if (row.itemName && !item) unknown.set(row.itemName, (unknown.get(row.itemName) ?? 0) + 1);
    if (!row.firstName && !row.lastName && !row.personalNumber) {
      skipped += 1;
      warn(`${label}: אין שם חייל${row.itemName ? ` ל"${row.itemName}"` : ''}, השורה דולגה`);
      continue;
    }

    const companyCode = row.company ? companyByKey.get(companyKey(row.company)) ?? null : null;
    const name = `${row.firstName} ${row.lastName}`.trim();
    let existing = row.personalNumber ? byPn.get(row.personalNumber) : undefined;
    if (!existing && companyCode) {
      const hits = byName.get(`${row.firstName}|${row.lastName}|${companyCode}`) ?? [];
      if (hits.length === 1) existing = hits[0];
    }

    let ref: SoldierRef;
    let key: string;
    let company: string;
    if (existing) {
      ref = { id: existing.id };
      key = `id:${existing.id}`;
      company = existing.company;
      if (!existing.isActive && !inactiveWarned.has(existing.id)) {
        inactiveWarned.add(existing.id);
        warn(`${name} אינו פעיל באפליקציה אך מופיע בקובץ. הציוד יירשם עליו כרגיל`);
      }
    } else if (options.createSoldiers && companyCode) {
      key = row.personalNumber ? `pn:${row.personalNumber}` : `nm:${row.firstName}|${row.lastName}|${companyCode}`;
      ref = { key };
      company = companyCode;
      if (!newSoldiers.has(key)) {
        let receiptNo = row.receiptNo;
        if (receiptNo && takenReceipts.has(`${companyCode}|${receiptNo}`)) {
          warn(`${label}: מספר קבלה ${receiptNo} כבר רשום על חייל אחר בפלוגה. ${name} ייווצר בלי מספר קבלה (הוא עדיין נרשם על הציוד)`);
          receiptNo = null;
        }
        if (receiptNo) takenReceipts.add(`${companyCode}|${receiptNo}`);
        newSoldiers.set(key, { key, firstName: row.firstName || '(לא ידוע)', lastName: row.lastName || '(לא ידוע)', company: companyCode, personalNumber: row.personalNumber, phone: row.phone, receiptNo });
      }
    } else {
      skipped += 1;
      const k = `${name}|${row.company}`;
      const hit = unmatched.get(k) ?? { name, company: row.company || '—', rows: 0 };
      hit.rows += 1;
      unmatched.set(k, hit);
      continue;
    }

    if (!item) {
      // The soldier is known but the file does not say what he holds: a person decides on the דרוש טיפול screen.
      skipped += 1;
      issues.push({
        kind: 'UNKNOWN_ITEM',
        rowNumber: row.rowNumber,
        raw: `${row.itemName} | ${row.serial ?? ''} | ${name} | ${row.company}`,
        detail: row.itemName ? `שם פריט שאינו בקטלוג: "${row.itemName}"${row.serial ? `, מסד ${row.serial}` : ''}` : `עמודת "סוג" ריקה${row.serial ? `, מסד ${row.serial}` : ''}`,
        soldier: ref,
        itemId: null,
        serial: row.serial,
        receiptNo: row.receiptNo,
      });
      continue;
    }
    seenItems.add(item.id);
    const want = wants.get(key) ?? { rows: [], ref, name, company, serials: new Map<string, SheetRow>(), plain: new Map<string, SheetRow[]>() };
    wants.set(key, want);
    want.rows.push(row);

    if (row.serial) {
      const sk = `${item.id}|${row.serial}`;
      const owner = claimed.get(sk);
      const conflictIssue = (soldierRef: SoldierRef, soldierName: string, r: SheetRow): void => {
        issues.push({
          kind: 'DUPLICATE_SERIAL',
          rowNumber: r.rowNumber,
          raw: `${item.name} | ${r.serial ?? ''} | ${soldierName} | ${r.company}`,
          detail: `${item.name} מסד ${r.serial} מופיע בקובץ אצל יותר מחייל אחד`,
          soldier: soldierRef,
          itemId: item.id,
          serial: r.serial,
          receiptNo: r.receiptNo,
        });
      };
      if (conflicted.has(sk)) {
        conflictClaims.get(sk)?.push({ key, row });
        conflictIssue(ref, name, row);
      } else if (owner === key) {
        skipped += 1;
        warn(`${label}: שורה כפולה, ${name} עם ${item.name} מסד ${row.serial} מופיע פעמיים. נספר פעם אחת`);
      } else if (owner) {
        // The file cannot say who holds the מסד, and a מסד can be on one soldier only. Each of them is still recorded as
        // holding the item (so the count matches the file), without the מסד, and a דרוש טיפול card lets a person say who
        // really has it. See the pass after the rows.
        conflicted.add(sk);
        const first = wants.get(owner);
        const firstRow = first?.serials.get(sk);
        if (first && firstRow) conflictIssue(first.ref, first.name, firstRow);
        conflictIssue(ref, name, row);
        conflictClaims.set(sk, [...(firstRow ? [{ key: owner, row: firstRow }] : []), { key, row }]);
        first?.serials.delete(sk);
        warn(`${label}: ${item.name} מסד ${row.serial} מופיע גם אצל ${first?.name ?? 'חייל אחר'} וגם אצל ${name}. נרשם אצל כל אחד מהם ללא מסד, ומחכה בדרוש טיפול להחלטה למי המסד`);
      } else {
        claimed.set(sk, key);
        want.serials.set(sk, row);
      }
    } else {
      want.plain.set(item.id, [...(want.plain.get(item.id) ?? []), row]);
    }
  }

  // A doubled מסד: whoever already holds it in the app keeps it; every other soldier it is listed for is recorded as
  // holding the item without a מסד (a flagged unit for a serial item, one more unit for a bulk item), never dropped.
  const instanceByKey = new Map(state.instances.map((i) => [`${i.itemId}|${i.serial}`, i]));
  const holderByInstance = new Map(state.open.flatMap((o) => (o.itemInstanceId ? [[o.itemInstanceId, o] as const] : [])));
  for (const [sk, claims] of conflictClaims) {
    const itemId = sk.split('|')[0] ?? '';
    const instance = instanceByKey.get(sk);
    const holder = instance ? holderByInstance.get(instance.id) : undefined;
    const keeper = holder ? claims.find((c) => c.key === `id:${holder.soldierId}`) : undefined;
    for (const c of claims) {
      const w = wants.get(c.key);
      if (!w) continue;
      if (c === keeper) w.serials.set(sk, c.row);
      else w.plain.set(itemId, [...(w.plain.get(itemId) ?? []), c.row]);
    }
  }

  // The file is the truth only for items it names (or named in an earlier import): the small gear added by hand is untouched.
  const scope = new Set<string>([...state.importedItemIds, ...seenItems]);

  const ops: SyncOps = { newSoldiers: [...newSoldiers.values()], returns: [], adds: [], receipts: [], issues: [], closeIssues: [] };
  const returnedIds = new Set<string>();
  let unchanged = 0;
  const appMade = (s: OpenSignature): boolean => state.lastImportAt !== null && s.signedAt > state.lastImportAt;

  const openByHolder = new Map<string, OpenSignature[]>();
  for (const s of state.open) {
    if (!scope.has(s.itemId)) continue;
    const k = `id:${s.soldierId}`;
    openByHolder.set(k, [...(openByHolder.get(k) ?? []), s]);
  }

  const nameOfSoldier = (id: string): string => {
    const s = soldierById.get(id);
    return s ? `${s.firstName} ${s.lastName}`.trim() : id;
  };
  const keepNote = new Set<string>();
  const keepWarn = (text: string): void => {
    if (keepNote.has(text)) return;
    keepNote.add(text);
    warn(text);
  };

  // Pass 1: what each soldier holds against what the file says: take back the surplus, fix receipts, add serial-less units.
  const holders = new Set<string>([...openByHolder.keys(), ...wants.keys()]);
  for (const holderKey of holders) {
    const want = wants.get(holderKey);
    const sigs = openByHolder.get(holderKey) ?? [];
    const soldierId = holderKey.slice(3);
    const who = want?.name ?? nameOfSoldier(soldierId);

    for (const sig of sigs.filter((s) => s.itemInstanceId !== null)) {
      const itemName = itemById.get(sig.itemId)?.name ?? '';
      const wanted = want?.serials.get(`${sig.itemId}|${sig.serial}`);
      if (wanted) {
        unchanged += 1;
        if (wanted.receiptNo && wanted.receiptNo !== sig.receiptNo) ops.receipts.push({ signatureId: sig.id, receiptNo: wanted.receiptNo });
        continue;
      }
      if (sig.stored > 0) keepWarn(`${who}: ${itemName} מסד ${sig.serial} מאופסן בנשקיה ואינו בקובץ, נשאר על שמו`);
      else if (appMade(sig)) keepWarn(`${who}: ${itemName} מסד ${sig.serial} נחתם באפליקציה אחרי הייבוא האחרון ואינו בקובץ, נשאר על שמו`);
      else {
        ops.returns.push({ signatureId: sig.id, quantity: sig.quantity });
        returnedIds.add(sig.id);
      }
    }

    const plainItems = new Set<string>([...sigs.filter((s) => s.itemInstanceId === null).map((s) => s.itemId), ...(want ? [...want.plain.keys()] : [])]);
    for (const itemId of plainItems) {
      const item = itemById.get(itemId);
      if (!item) continue;
      const mine = sigs.filter((s) => s.itemInstanceId === null && s.itemId === itemId);
      const have = mine.reduce((n, s) => n + s.quantity, 0);
      const fileRows = want?.plain.get(itemId) ?? [];
      const need = fileRows.length;

      if (have > need) {
        // Newest first, never the units in אפסון or what the app signed after the last import.
        let surplus = have - need;
        for (const sig of [...mine].sort((a, b) => b.signedAt.getTime() - a.signedAt.getTime())) {
          if (surplus === 0) break;
          const free = sig.quantity - sig.stored;
          if (appMade(sig) || free <= 0) continue;
          const take = Math.min(free, surplus);
          ops.returns.push({ signatureId: sig.id, quantity: take });
          if (take === sig.quantity) returnedIds.add(sig.id);
          surplus -= take;
        }
        if (surplus > 0) keepWarn(`${who}: ${item.name} באפליקציה ${have}, בקובץ ${need}. ${surplus} יחידות לא הוחזרו כי הן מאופסנות או נחתמו אחרי הייבוא האחרון`);
      }
      unchanged += Math.min(have, need);

      const receipt = fileRows.find((r) => r.receiptNo)?.receiptNo ?? null;
      if (receipt) for (const sig of mine) if (!returnedIds.has(sig.id) && sig.receiptNo !== receipt) ops.receipts.push({ signatureId: sig.id, receiptNo: receipt });

      if (need > have && want) {
        const missing = need - have;
        const first = fileRows[0];
        if (!first) continue;
        const base = { soldier: want.ref, itemId, serial: null, newInstance: false, receiptNo: receipt, notes: first.notes, rowNumber: first.rowNumber, raw: `${item.name} | | ${want.name} | ${first.company}` };
        if (item.isSerialized) {
          // A מסד item with no מסד: one flagged signature for the units (a soldier has one open signature without a מסד per
          // item), as the app refuses to create them but the file has them.
          ops.adds.push({ ...base, quantity: missing, flagged: true });
        } else {
          ops.adds.push({ ...base, quantity: missing, flagged: false });
        }
      }
    }
  }

  // Pass 2: serial units. After pass 1 so that a מסד moving from one soldier to another is first taken back, then given.
  const holderOf = new Map<string, OpenSignature>();
  for (const s of state.open) if (s.itemInstanceId) holderOf.set(s.itemInstanceId, s);
  const instanceBy = new Map(state.instances.map((i) => [`${i.itemId}|${i.serial}`, i]));
  for (const want of wants.values()) {
    for (const [sk, row] of want.serials) {
      const [itemId = '', serial = ''] = sk.split('|');
      const item = itemById.get(itemId);
      if (!item) continue;
      const instance = instanceBy.get(sk);
      const holder = instance ? holderOf.get(instance.id) : undefined;
      const mine = holder && 'id' in want.ref && holder.soldierId === want.ref.id;
      if (mine) continue;
      if (instance && instance.status !== 'OK') {
        warn(`שורה ${row.rowNumber}: ${item.name} מסד ${serial} מסומן "${instance.status}" ולכן לא נרשם על ${want.name}`);
        continue;
      }
      if (holder && !returnedIds.has(holder.id)) {
        warn(`שורה ${row.rowNumber}: ${item.name} מסד ${serial} חתום על ${nameOfSoldier(holder.soldierId)} ולא ניתן להעביר אותו ל-${want.name}`);
        continue;
      }
      ops.adds.push({
        soldier: want.ref,
        itemId,
        serial,
        newInstance: !instance,
        quantity: 1,
        receiptNo: row.receiptNo,
        notes: row.notes,
        rowNumber: row.rowNumber,
        flagged: false,
        raw: `${item.name} | ${serial} | ${want.name} | ${row.company}`,
      });
    }
  }

  // Problems the file leaves for a person: raised once. One already open stays as it is, one already settled is not raised
  // again, and an open one the file no longer has is closed (the file was fixed).
  const keyOf = (i: IssueOp): string => issueKey({ kind: i.kind, soldier: 'id' in i.soldier ? i.soldier.id : i.soldier.key, itemId: i.itemId, serial: i.serial, raw: i.raw });
  const openKeys = new Map(state.openIssues.map((o) => [o.key, o.id]));
  const settled = new Set(state.resolvedIssueKeys);
  const current = new Map<string, IssueOp>();
  for (const i of issues) if (!settled.has(keyOf(i))) current.set(keyOf(i), i);
  ops.issues = [...current].filter(([k]) => !openKeys.has(k)).map(([, i]) => i);
  ops.closeIssues = [...openKeys].filter(([k]) => !current.has(k)).map(([, id]) => id);

  const unknownItems = [...unknown].map(([name, n]) => ({ name, rows: n })).sort((a, b) => b.rows - a.rows);
  const unknownRows = unknownItems.reduce((n, u) => n + u.rows, 0);
  if (rows.length > 0 && unknownRows / rows.length > UNKNOWN_SHARE_BLOCK) {
    problems.push({ level: 'blocking', text: `${unknownRows} מתוך ${rows.length} שורות מציינות פריטים שאינם בקטלוג. כנראה לא הקובץ הנכון, או שחסרים שמות במיפוי שמות` });
  }
  if (rows.length > 0 && wants.size === 0) problems.push({ level: 'blocking', text: 'אף שורה בקובץ לא זוהתה, אין מה לייבא' });
  if (unknownItems.length > 0) {
    warn(`${unknownItems.length} סוגי פריטים אינם בקטלוג ולא ייובאו (${unknownRows} שורות). אפשר להוסיף אותם כשם חלופי במיפוי שמות ולהעלות שוב`);
  }
  if (!meta.hasReceiptColumn) warn('בקובץ אין עמודת "קבלה", מספרי הקבלה לא יתעדכנו');

  // Per-soldier view for the preview.
  const nameOfRef = (ref: SoldierRef): { name: string; company: string; status: SoldierChange['status'] } => {
    if ('id' in ref) {
      const s = soldierById.get(ref.id);
      return { name: nameOfSoldier(ref.id), company: s?.company ?? '', status: wants.has(`id:${ref.id}`) ? 'existing' : 'not-in-file' };
    }
    const n = newSoldiers.get(ref.key);
    return { name: n ? `${n.firstName} ${n.lastName}`.trim() : ref.key, company: n?.company ?? '', status: 'new' };
  };
  const changes = new Map<string, SoldierChange>();
  const changeOf = (ref: SoldierRef): SoldierChange => {
    const k = 'id' in ref ? `id:${ref.id}` : ref.key;
    let c = changes.get(k);
    if (!c) {
      c = { ...nameOfRef(ref), adds: [], returns: [], receipts: 0 };
      changes.set(k, c);
    }
    return c;
  };
  for (const a of ops.adds) {
    changeOf(a.soldier).adds.push({ item: itemById.get(a.itemId)?.name ?? '', serial: a.serial, quantity: a.quantity, ...(a.flagged ? { note: 'ללא מסד בקובץ' } : {}) });
  }
  const sigById = new Map(state.open.map((s) => [s.id, s]));
  for (const r of ops.returns) {
    const sig = sigById.get(r.signatureId);
    if (!sig) continue;
    changeOf({ id: sig.soldierId }).returns.push({ item: itemById.get(sig.itemId)?.name ?? '', serial: sig.serial, quantity: r.quantity });
  }
  for (const r of ops.receipts) {
    const sig = sigById.get(r.signatureId);
    if (sig) changeOf({ id: sig.soldierId }).receipts += 1;
  }

  const returnUnits = ops.returns.reduce((n, r) => n + r.quantity, 0);
  const scopeUnits = state.open.filter((s) => scope.has(s.itemId)).reduce((n, s) => n + s.quantity, 0);
  const changeList = [...changes.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));

  return {
    ops,
    plan: {
      sheetName: meta.sheetName,
      totals: {
        rows: rows.length,
        skippedRows: skipped,
        soldiersInFile: wants.size,
        soldiersNew: newSoldiers.size,
        soldiersChanged: changeList.length,
        adds: ops.adds.reduce((n, a) => n + a.quantity, 0),
        returns: returnUnits,
        receipts: ops.receipts.length,
        unchanged,
        flagged: ops.adds.filter((a) => a.flagged).reduce((n, a) => n + a.quantity, 0),
      },
      changes: changeList,
      unknownItems,
      unmatchedSoldiers: [...unmatched.values()],
      problems,
      returnShare: { units: returnUnits, ofUnits: scopeUnits },
      needsPhrase: returnUnits >= PHRASE_MIN_UNITS && returnUnits > scopeUnits * PHRASE_SHARE,
      hasReceiptColumn: meta.hasReceiptColumn,
      review: { total: current.size, added: ops.issues.length, closed: ops.closeIssues.length },
    },
  };
}
