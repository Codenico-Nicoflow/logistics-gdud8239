import { describe, expect, it } from 'vitest';
import type { SheetRow } from './parse-sheet';
import { issueKey, planSync, type OpenSignature, type SyncState } from './plan-sync';

const META = { sheetName: 'צלמ', hasReceiptColumn: true };
const OLD = new Date('2026-01-01T00:00:00Z');
const LAST_IMPORT = new Date('2026-06-01T00:00:00Z');

function row(n: number, o: Partial<SheetRow>): SheetRow {
  return { rowNumber: n, itemName: 'M-4', serial: null, firstName: 'דנה', lastName: 'כהן', company: 'א', phone: null, personalNumber: '1001', receiptNo: null, notes: null, ...o };
}

function state(o: Partial<SyncState> = {}): SyncState {
  return {
    companies: [{ code: 'A', name: 'א' }],
    items: [
      { id: 'm4', name: 'M-4', aliases: [], isSerialized: true },
      { id: 'm5', name: 'M5', aliases: ['כוונת M5'], isSerialized: false },
      { id: 'mag', name: 'מחסנית', aliases: [], isSerialized: false },
    ],
    soldiers: [{ id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1001', company: 'A', isActive: true }],
    instances: [],
    open: [],
    lastImportAt: null,
    importedItemIds: [],
    openIssues: [],
    resolvedIssueKeys: [],
    ...o,
  };
}

function sig(o: Partial<OpenSignature> & Pick<OpenSignature, 'id'>): OpenSignature {
  return { soldierId: 's1', itemId: 'm4', itemInstanceId: null, serial: null, quantity: 1, stored: 0, receiptNo: null, signedAt: OLD, ...o };
}

const heldM4 = (serial: string, id = `sig-${serial}`, soldierId = 's1'): [OpenSignature, SyncState['instances'][number]] => [
  sig({ id, soldierId, itemInstanceId: `i-${serial}`, serial }),
  { id: `i-${serial}`, itemId: 'm4', serial, status: 'OK' },
];

describe('planSync', () => {
  it('issues what the file lists and the soldier does not hold yet', () => {
    const { ops, plan } = planSync([row(2, { serial: '111' })], state(), { createSoldiers: false }, META);
    expect(ops.adds).toHaveLength(1);
    expect(ops.adds[0]).toMatchObject({ itemId: 'm4', serial: '111', newInstance: true, quantity: 1 });
    expect(plan.totals).toMatchObject({ adds: 1, returns: 0, soldiersChanged: 1 });
  });

  it('changes nothing when the same file is uploaded again', () => {
    const [s, i] = heldM4('111');
    const { ops, plan } = planSync([row(2, { serial: '111' })], state({ open: [s], instances: [i] }), { createSoldiers: false }, META);
    expect(ops).toEqual({ newSoldiers: [], returns: [], adds: [], receipts: [], issues: [], closeIssues: [] });
    expect(plan.totals.unchanged).toBe(1);
    expect(plan.changes).toEqual([]);
  });

  it('credits a מסד the new file no longer shows for that soldier', () => {
    const [s1, i1] = heldM4('111');
    const [s2, i2] = heldM4('222');
    const { ops } = planSync([row(2, { serial: '111' })], state({ open: [s1, s2], instances: [i1, i2] }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'sig-222', quantity: 1 }]);
  });

  it('credits the whole item when the soldier is no longer in the file at all', () => {
    const [s, i] = heldM4('111');
    const other = row(2, { serial: '999', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' });
    const st = state({
      open: [s],
      instances: [i],
      soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }],
    });
    const { ops, plan } = planSync([other], st, { createSoldiers: false }, META);
    expect(ops.returns.map((r) => r.signatureId)).toEqual(['sig-111']);
    expect(plan.changes.find((c) => c.name === 'דנה כהן')?.status).toBe('not-in-file');
  });

  it('moves a מסד from one soldier to another: credit, then issue', () => {
    const [s, i] = heldM4('111');
    const st = state({
      open: [s],
      instances: [i],
      soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }],
    });
    const { ops } = planSync([row(2, { serial: '111', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })], st, { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'sig-111', quantity: 1 }]);
    expect(ops.adds).toHaveLength(1);
    expect(ops.adds[0]).toMatchObject({ soldier: { id: 's2' }, serial: '111', newInstance: false });
  });

  it('does not move a מסד whose holder is protected (stored or signed after the last import)', () => {
    const [s, i] = heldM4('111');
    const protectedSig = { ...s, signedAt: new Date('2026-07-01T00:00:00Z') };
    const st = state({
      open: [protectedSig],
      instances: [i],
      lastImportAt: LAST_IMPORT,
      soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }],
    });
    const { ops, plan } = planSync([row(2, { serial: '111', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })], st, { createSoldiers: false }, META);
    expect(ops.returns).toEqual([]);
    expect(ops.adds).toEqual([]);
    expect(plan.problems.some((p) => p.text.includes('ולא ניתן להעביר'))).toBe(true);
  });

  it('brings a bulk item down to the count in the file (M5: 1 in the file, 2 held)', () => {
    const held = sig({ id: 'b1', itemId: 'm5', quantity: 2 });
    const { ops } = planSync([row(2, { itemName: 'M5' })], state({ open: [held] }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'b1', quantity: 1 }]);
  });

  it('raises a bulk item to the count in the file', () => {
    const held = sig({ id: 'b1', itemId: 'm5', quantity: 1 });
    const { ops } = planSync([row(2, { itemName: 'M5' }), row(3, { itemName: 'כוונת M5' })], state({ open: [held] }), { createSoldiers: false }, META);
    expect(ops.adds).toHaveLength(1);
    expect(ops.adds[0]).toMatchObject({ itemId: 'm5', quantity: 1, serial: null, flagged: false });
  });

  it('takes M5 away entirely when the file lists it for others but not for this soldier', () => {
    const held = sig({ id: 'b1', itemId: 'm5', quantity: 1 });
    const st = state({
      open: [held],
      soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }],
    });
    const { ops } = planSync([row(2, { itemName: 'M5', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })], st, { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'b1', quantity: 1 }]);
    expect(ops.adds).toHaveLength(1);
  });

  it('imports a מסד item with no מסד as a flagged unit', () => {
    const { ops, plan } = planSync([row(2, { serial: null })], state(), { createSoldiers: false }, META);
    expect(ops.adds[0]).toMatchObject({ itemId: 'm4', serial: null, flagged: true, quantity: 1 });
    expect(plan.totals.flagged).toBe(1);
  });

  it('replaces a flagged no-מסד signature once the file gives the מסד', () => {
    const flagged = sig({ id: 'f1' });
    const { ops } = planSync([row(2, { serial: '555' })], state({ open: [flagged] }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'f1', quantity: 1 }]);
    expect(ops.adds[0]).toMatchObject({ serial: '555' });
  });

  it('never touches an item the file does not name (small gear added by hand)', () => {
    const mags = sig({ id: 'mag1', itemId: 'mag', quantity: 6 });
    const [s, i] = heldM4('111');
    const { ops } = planSync([row(2, { serial: '111' })], state({ open: [s, mags], instances: [i] }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([]);
  });

  it('keeps the file the truth for an item an earlier import handed out, even if it vanished from the file', () => {
    const [s, i] = heldM4('111');
    const mag = sig({ id: 'mag1', itemId: 'mag', quantity: 2 });
    const { ops } = planSync([row(2, { serial: '111' })], state({ open: [s, mag], instances: [i], importedItemIds: ['mag'] }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([{ signatureId: 'mag1', quantity: 2 }]);
  });

  it('leaves alone what the app signed after the last import, and what sits in אפסון', () => {
    const [s, i] = heldM4('222');
    const appMade = { ...s, signedAt: new Date('2026-07-01T00:00:00Z') };
    const [s3, i3] = heldM4('333');
    const stored = { ...s3, stored: 1 };
    const { ops, plan } = planSync([row(2, { serial: '111' })], state({ open: [appMade, stored], instances: [i, i3], lastImportAt: LAST_IMPORT }), { createSoldiers: false }, META);
    expect(ops.returns).toEqual([]);
    expect(plan.problems.filter((p) => p.level === 'warning').length).toBeGreaterThanOrEqual(2);
  });

  it('does not hand a מסד marked broken to anyone', () => {
    const inst = { id: 'i-9', itemId: 'm4', serial: '9', status: 'IN_REPAIR' };
    const { ops, plan } = planSync([row(2, { serial: '9' })], state({ instances: [inst] }), { createSoldiers: false }, META);
    expect(ops.adds).toEqual([]);
    expect(plan.problems[0]?.text).toContain('IN_REPAIR');
  });

  it('updates the receipt number when the file has a different one', () => {
    const [s, i] = heldM4('111');
    const held = { ...s, receiptNo: '5' };
    const { ops, plan } = planSync([row(2, { serial: '111', receiptNo: '70' })], state({ open: [held], instances: [i] }), { createSoldiers: false }, META);
    expect(ops.receipts).toEqual([{ signatureId: 'sig-111', receiptNo: '70' }]);
    expect(plan.totals.receipts).toBe(1);
  });

  it('puts the file receipt on new signatures', () => {
    const { ops } = planSync([row(2, { serial: '111', receiptNo: '70' })], state(), { createSoldiers: false }, META);
    expect(ops.adds[0]?.receiptNo).toBe('70');
  });

  it('creates a soldier the app lacks only when asked, and reports it otherwise', () => {
    const fresh = row(2, { serial: '7', firstName: 'חדש', lastName: 'מאוד', personalNumber: '2002' });
    const off = planSync([fresh], state(), { createSoldiers: false }, META);
    expect(off.ops.newSoldiers).toEqual([]);
    expect(off.plan.unmatchedSoldiers).toHaveLength(1);
    const on = planSync([fresh], state(), { createSoldiers: true }, META);
    expect(on.ops.newSoldiers).toHaveLength(1);
    expect(on.ops.adds[0]?.soldier).toEqual({ key: 'pn:2002' });
    expect(on.plan.changes[0]?.status).toBe('new');
  });

  it('gives a new soldier his serial-less units too', () => {
    const fresh = row(2, { itemName: 'M5', firstName: 'חדש', lastName: 'מאוד', personalNumber: '2002' });
    const { ops } = planSync([fresh], state(), { createSoldiers: true }, META);
    expect(ops.adds).toHaveLength(1);
    expect(ops.adds[0]).toMatchObject({ itemId: 'm5', soldier: { key: 'pn:2002' } });
  });

  it('creates a new soldier without a receipt number that is already on someone in the company', () => {
    const taken = state({ soldiers: [{ id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1001', company: 'A', isActive: true, receiptNo: '70' }] });
    const rows = [
      row(2, { serial: '1', firstName: 'חדש', lastName: 'אחד', personalNumber: '2001', receiptNo: '70' }),
      row(3, { serial: '2', firstName: 'חדש', lastName: 'שתיים', personalNumber: '2002', receiptNo: '71' }),
      row(4, { serial: '3', firstName: 'חדש', lastName: 'שלוש', personalNumber: '2003', receiptNo: '71' }),
    ];
    const { ops, plan } = planSync(rows, taken, { createSoldiers: true }, META);
    expect(ops.newSoldiers.map((s) => s.receiptNo)).toEqual([null, '71', null]);
    // The equipment still carries the number the file has.
    expect(ops.adds.map((a) => a.receiptNo)).toEqual(['70', '71', '71']);
    expect(plan.problems.filter((p) => p.text.includes('מספר קבלה'))).toHaveLength(2);
  });

  it('matches a soldier without a personal number by name inside the company', () => {
    const noPn = state({ soldiers: [{ id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: null, company: 'A', isActive: true }] });
    const { ops } = planSync([row(2, { serial: '1', personalNumber: null })], noPn, { createSoldiers: false }, META);
    expect(ops.adds[0]?.soldier).toEqual({ id: 's1' });
  });

  it('reports unknown item names and skips those rows', () => {
    const { plan, ops } = planSync([row(2, { serial: '1' }), row(3, { itemName: 'לאופולד 40', serial: '2' })], state(), { createSoldiers: false }, META);
    expect(plan.unknownItems).toEqual([{ name: 'לאופולד 40', rows: 1 }]);
    expect(ops.adds).toHaveLength(1);
  });

  it('blocks a file that is mostly unknown items (wrong file)', () => {
    const rows = [1, 2, 3].map((n) => row(n, { itemName: `לא קיים ${n}`, serial: String(n) }));
    const { plan } = planSync([...rows, row(9, { serial: '1' })], state(), { createSoldiers: false }, META);
    expect(plan.problems.some((p) => p.level === 'blocking')).toBe(true);
  });

  it('counts a serial listed twice for one soldier once', () => {
    const { ops, plan } = planSync([row(2, { serial: '1' }), row(3, { serial: '1' })], state(), { createSoldiers: false }, META);
    expect(ops.adds).toHaveLength(1);
    expect(plan.problems.some((p) => p.text.includes('שורה כפולה'))).toBe(true);
  });

  it('records both soldiers a doubled serial is listed for as holding the item, without the serial, and says so', () => {
    const rows = [row(2, { serial: '1' }), row(3, { serial: '1', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' }), row(4, { serial: '2' })];
    const st = state({ soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }] });
    const { ops, plan } = planSync(rows, st, { createSoldiers: false }, META);
    // 2 goes to דנה with its serial; the doubled serial 1 becomes one flagged unit each, so the count matches the file.
    expect(ops.adds.filter((a) => a.serial === '2')).toHaveLength(1);
    const flagged = ops.adds.filter((a) => a.flagged);
    expect(flagged.map((a) => ('id' in a.soldier ? a.soldier.id : a.soldier.key)).sort()).toEqual(['s1', 's2']);
    expect(flagged.every((a) => a.serial === null)).toBe(true);
    expect(ops.adds.reduce((n, a) => n + a.quantity, 0)).toBe(3);
    expect(plan.problems.some((p) => p.text.includes('ללא מסד'))).toBe(true);
  });

  it('lets the soldier who already holds a doubled serial in the app keep it, and records the other without it', () => {
    const [s, i] = heldM4('1');
    const rows = [row(2, { serial: '1' }), row(3, { serial: '1', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })];
    const st = state({ open: [s], instances: [i], soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }] });
    const { ops } = planSync(rows, st, { createSoldiers: false }, META);
    expect(ops.returns).toEqual([]);
    expect(ops.adds).toHaveLength(1);
    expect(ops.adds[0]).toMatchObject({ soldier: { id: 's2' }, serial: null, flagged: true });
  });

  it('does not add the flagged units again on the next upload of the same file', () => {
    const rows = [row(2, { serial: '1' }), row(3, { serial: '1', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })];
    const flaggedHeld = [sig({ id: 'f1', soldierId: 's1' }), sig({ id: 'f2', soldierId: 's2' })];
    const st = state({ open: flaggedHeld, soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }] });
    const { ops } = planSync(rows, st, { createSoldiers: false }, META);
    expect(ops.adds).toEqual([]);
    expect(ops.returns).toEqual([]);
  });

  it('treats a row with no מ.א. as the person the file gives a מ.א. elsewhere, so a new soldier is made once', () => {
    const rows = [
      row(2, { itemName: 'M5', firstName: 'דוד', lastName: 'אלימלך', personalNumber: '5480115' }),
      row(3, { itemName: 'מחסנית', firstName: 'דוד', lastName: 'אלימלך', personalNumber: null }),
    ];
    const { ops } = planSync(rows, state(), { createSoldiers: true }, META);
    expect(ops.newSoldiers).toHaveLength(1);
    expect(ops.newSoldiers[0]?.personalNumber).toBe('5480115');
    expect(ops.adds).toHaveLength(2);
  });

  it('does not guess a מ.א. when the same name has two different numbers', () => {
    const rows = [
      row(2, { itemName: 'M5', firstName: 'יובל', lastName: 'רחמן', personalNumber: '1' }),
      row(3, { itemName: 'M5', firstName: 'יובל', lastName: 'רחמן', personalNumber: '2' }),
      row(4, { itemName: 'M5', firstName: 'יובל', lastName: 'רחמן', personalNumber: null }),
    ];
    const { ops } = planSync(rows, state(), { createSoldiers: true }, META);
    expect(ops.newSoldiers).toHaveLength(3);
  });

  it('asks for a typed confirmation when a large share of what is held would be credited', () => {
    const held: OpenSignature[] = [];
    const instances: SyncState['instances'] = [];
    for (let n = 0; n < 30; n += 1) {
      const [s, i] = heldM4(String(n));
      held.push(s);
      instances.push(i);
    }
    const { plan } = planSync([row(2, { serial: '0' })], state({ open: held, instances }), { createSoldiers: false }, META);
    expect(plan.returnShare).toEqual({ units: 29, ofUnits: 30 });
    expect(plan.needsPhrase).toBe(true);
  });
});

describe('what is left for דרוש טיפול', () => {
  const blank = row(2, { itemName: '', serial: '4133' });
  const keyOfBlank = (): string => issueKey({ kind: 'UNKNOWN_ITEM', soldier: 's1', itemId: null, serial: '4133', raw: ' | 4133 | דנה כהן | א' });

  it('raises a row with no item type, for a soldier who is known, instead of dropping it', () => {
    const { ops, plan } = planSync([blank], state(), { createSoldiers: false }, META);
    expect(ops.issues).toHaveLength(1);
    expect(ops.issues[0]).toMatchObject({ kind: 'UNKNOWN_ITEM', soldier: { id: 's1' }, serial: '4133', itemId: null });
    expect(plan.review).toEqual({ total: 1, added: 1, closed: 0 });
  });

  it('raises an item name the catalog lacks, with the soldier and serial it came with', () => {
    const { ops } = planSync([row(2, { itemName: 'לאופולד 40', serial: '9' })], state(), { createSoldiers: false }, META);
    expect(ops.issues[0]).toMatchObject({ kind: 'UNKNOWN_ITEM', serial: '9' });
    expect(ops.issues[0]?.detail).toContain('לאופולד 40');
  });

  it('creates the soldier a blank row names, so the row can be given an item later', () => {
    const { ops } = planSync([row(2, { itemName: '', serial: '1', firstName: 'חדש', lastName: 'מאוד', personalNumber: '2002' })], state(), { createSoldiers: true }, META);
    expect(ops.newSoldiers).toHaveLength(1);
    expect(ops.issues[0]?.soldier).toEqual({ key: 'pn:2002' });
  });

  it('raises a conflicted serial once for every soldier it is listed for', () => {
    const rows = [row(2, { serial: '1' }), row(3, { serial: '1', firstName: 'רון', lastName: 'לוי', personalNumber: '1002' })];
    const st = state({ soldiers: [...state().soldiers, { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '1002', company: 'A', isActive: true }] });
    const { ops } = planSync(rows, st, { createSoldiers: false }, META);
    expect(ops.issues.filter((i) => i.kind === 'DUPLICATE_SERIAL').map((i) => ('id' in i.soldier ? i.soldier.id : i.soldier.key)).sort()).toEqual(['s1', 's2']);
  });

  it('does not raise again what is already open, and closes what a corrected file no longer has', () => {
    const open = planSync([blank], state({ openIssues: [{ id: 'i1', key: keyOfBlank() }] }), { createSoldiers: false }, META);
    expect(open.ops.issues).toEqual([]);
    expect(open.ops.closeIssues).toEqual([]);
    expect(open.plan.review).toEqual({ total: 1, added: 0, closed: 0 });

    const fixed = planSync([row(2, { serial: '111' })], state({ openIssues: [{ id: 'i1', key: keyOfBlank() }] }), { createSoldiers: false }, META);
    expect(fixed.ops.closeIssues).toEqual(['i1']);
    expect(fixed.plan.review.closed).toBe(1);
  });

  it('never raises again what a person already settled', () => {
    const { ops, plan } = planSync([blank], state({ resolvedIssueKeys: [keyOfBlank()] }), { createSoldiers: false }, META);
    expect(ops.issues).toEqual([]);
    expect(plan.review.total).toBe(0);
  });
});
