import { describe, expect, it } from 'vitest';
import { planImport, TEMP_RASAP_LAST, type ImportState } from './plan-import';
import type { ParsedWorkbook } from './parse-workbook';

const soldier = (id: string, firstName: string, lastName: string, personalNumber: string | null, company = 'A', hasForm = false) => ({ id, firstName, lastName, personalNumber, company, hasForm });

const state = (over: Partial<ImportState> = {}): ImportState => ({
  companies: [{ name: 'פלוגה א', code: 'A' }, { name: 'רפואה', code: 'MED' }],
  items: new Map(),
  soldiers: [soldier('s1', 'דנה', 'כהן', '111'), soldier('s2', 'רון', 'לוי', '222'), soldier('s3', 'אלון', 'חגי', '333')],
  rasaps: new Map(),
  ...over,
});

const row = (name: string, personalNumber: string | null, lines: [string, number][], rowNo = 6) => ({
  sheet: 'פלוגה א',
  row: rowNo,
  name,
  personalNumber,
  phone: null as string | null,
  lines: lines.map(([item, quantity]) => ({ item, quantity, note: null })),
});

const parsed = (over: Partial<ParsedWorkbook> = {}): ParsedWorkbook => ({
  summary: [{ name: 'ווסט', stock: 10 }, { name: 'שולחן', stock: null }],
  companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: [row('דנה כהן', '111', [['ווסט', 2]]), row('רון לוי', '222', [])] }],
  rasapBlocks: [],
  problems: [],
  ...over,
});

describe('soldiers', () => {
  it('imports a soldier found by personal number, and leaves out one who has nothing on his row', () => {
    const plan = planImport(parsed(), state());
    expect(plan.soldiers).toEqual([{ company: 'A', name: 'דנה כהן', soldierId: 's1', create: null, key: null, status: 'import', lines: [{ item: 'ווסט', quantity: 2, note: null }] }]);
    expect(plan.totals).toMatchObject({ soldiersImport: 1, units: 2 });
  });

  it('finds a soldier with no number by his exact name within the company, if only one has it', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: [row('רון לוי', null, [['ווסט', 1]])] }] });
    expect(planImport(p, state()).soldiers[0]).toMatchObject({ soldierId: 's2', status: 'import' });
    const twins = state({ soldiers: [soldier('s2', 'רון', 'לוי', null), soldier('s9', 'רון', 'לוי', null)] });
    expect(planImport(p, twins).soldiers[0]).toMatchObject({ soldierId: null, status: 'unmatched' });
  });

  it('reports a soldier with equipment who is not in the app, and does not import him', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: [row('זר זר', '999', [['ווסט', 1]])] }] });
    const plan = planImport(p, state());
    expect(plan.soldiers[0]).toMatchObject({ status: 'unmatched', soldierId: null });
    expect(plan.problems.some((x) => x.level === 'warning' && x.text.includes('זר זר'))).toBe(true);
    expect(plan.totals.soldiersUnmatched).toBe(1);
  });

  it('leaves alone a soldier who already has forms', () => {
    const plan = planImport(parsed(), state({ soldiers: [soldier('s1', 'דנה', 'כהן', '111', 'A', true)] }));
    expect(plan.soldiers[0]).toMatchObject({ status: 'has-equipment' });
    expect(plan.totals).toMatchObject({ soldiersImport: 0, soldiersSkipped: 1, units: 0 });
  });

  it('merges a soldier who appears twice, and says so', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: [row('דנה כהן', '111', [['ווסט', 1]], 6), row('דנה כהן', '111', [['ווסט', 2]], 9)] }] });
    const plan = planImport(p, state());
    expect(plan.soldiers[0]?.lines).toEqual([{ item: 'ווסט', quantity: 3, note: null }]);
    expect(plan.problems.some((x) => x.text.includes('יותר מפעם אחת'))).toBe(true);
  });

  it('blocks a tab whose company the app does not have', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה ד', columns: [], soldiers: [] }] });
    expect(planImport(p, state()).problems).toContainEqual(expect.objectContaining({ level: 'blocking', text: expect.stringContaining('פלוגה ד') }));
  });
});

describe('companies', () => {
  it('treats a tab called `פלוגה א` and a company called `א` as the same one', () => {
    const plan = planImport(parsed(), state({ companies: [{ name: 'א', code: 'A' }] }));
    expect(plan.soldiers[0]).toMatchObject({ company: 'A', soldierId: 's1', status: 'import' });
    expect(plan.problems.filter((p) => p.level === 'blocking')).toEqual([]);
  });

  it('matches the other way round too, and a company with no פלוגה in its name as is', () => {
    const p = parsed({ companyTabs: [{ sheet: 'מסייעת', columns: ['ווסט'], soldiers: [row('דנה כהן', '111', [['ווסט', 1]])] }] });
    expect(planImport(p, state({ companies: [{ name: 'פלוגה מסייעת', code: 'A' }] })).soldiers[0]?.soldierId).toBe('s1');
    expect(planImport(p, state({ companies: [{ name: 'מסייעת', code: 'A' }] })).soldiers[0]?.soldierId).toBe('s1');
  });

  it('lists the companies the app does have when a tab matches none, so the mismatch can be seen', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה ד', columns: [], soldiers: [] }] });
    const blocking = planImport(p, state({ companies: [{ name: 'א', code: 'A' }, { name: 'ב', code: 'B' }] })).problems.find((x) => x.level === 'blocking');
    expect(blocking?.text).toContain('פלוגה ד');
    expect(blocking?.text).toContain('א, ב');
  });

  it('blocks too when two companies in the app have exactly the same name, as a duplicated מפקדה does', () => {
    const plan = planImport(parsed(), state({ companies: [{ name: 'פלוגה א', code: 'A' }, { name: 'פלוגה א', code: 'A2' }] }));
    expect(plan.problems.find((x) => x.level === 'blocking')?.text).toContain('2 פלוגות');
  });

  it('blocks, and says why, when two companies in the app read the same, since the name cannot tell them apart', () => {
    const plan = planImport(parsed(), state({ companies: [{ name: 'פלוגה א', code: 'A' }, { name: 'א', code: 'A2' }] }));
    const blocking = plan.problems.find((x) => x.level === 'blocking');
    expect(blocking?.text).toContain('2 פלוגות');
    expect(plan.soldiers).toEqual([]);
  });
});

describe('the catalog', () => {
  it('creates every item the file names, with מצבה from the summary, and marks the grid columns', () => {
    const plan = planImport(parsed(), state());
    expect(plan.items).toEqual([
      { name: 'ווסט', stock: 10, isNew: true, showInGrid: true, existingId: null, sortOrder: 10, reorder: false },
      { name: 'שולחן', stock: 0, isNew: true, showInGrid: false, existingId: null, sortOrder: 20, reorder: false },
    ]);
  });

  it('keeps the order the file has, not alphabetical: the summary first, then what only a tab or the רס"פים list', () => {
    const p = parsed({
      summary: [{ name: 'תיק', stock: 5 }, { name: 'אפוד', stock: 5 }, { name: 'מייחם', stock: null }],
      companyTabs: [{ sheet: 'פלוגה א', columns: ['קסדה', 'אפוד', 'בגד'], soldiers: [] }],
      rasapBlocks: [{ sheet: 'רספים', title: 'פלוגה א · רס״פ אלון חגי', company: 'פלוגה א', rasapNames: ['אלון חגי'], lines: [{ item: 'דלי', quantity: 1, note: null }, { item: 'מייחם', quantity: 1, note: null }] }],
    });
    const items = planImport(p, state()).items;
    expect(items.map((i) => i.name)).toEqual(['תיק', 'אפוד', 'מייחם', 'קסדה', 'בגד', 'דלי']);
    expect(items.map((i) => i.sortOrder)).toEqual([10, 20, 30, 40, 50, 60]);
  });

  it('moves an existing item whose place differs from the file’s, and only moves it', () => {
    const p = parsed({ summary: [{ name: 'ווסט', stock: 10 }, { name: 'שולחן', stock: 3 }] });
    const items = new Map([
      ['ווסט', { id: 'i1', stockQty: 50, heldQty: 0, sortOrder: 0 }],
      ['שולחן', { id: 'i2', stockQty: 3, heldQty: 0, sortOrder: 20 }],
    ]);
    const plan = planImport(p, state({ items }));
    expect(plan.items.map((i) => [i.name, i.reorder, i.sortOrder])).toEqual([['ווסט', true, 10], ['שולחן', false, 20]]);
    expect(plan.items[0]).toMatchObject({ isNew: false, stock: 50 });
    expect(plan.totals).toMatchObject({ itemsNew: 0, itemsExisting: 2, itemsReordered: 1 });
  });

  it('does not count an existing item that already sits in the file’s place, nor a new one', () => {
    const items = new Map([['ווסט', { id: 'i1', stockQty: 50, heldQty: 0, sortOrder: 10 }]]);
    const plan = planImport(parsed(), state({ items }));
    expect(plan.totals.itemsReordered).toBe(0);
    expect(plan.items.find((i) => i.name === 'שולחן')).toMatchObject({ isNew: true, reorder: false });
  });

  it('raises a new item’s מצבה to what the file hands out when the sheet’s figure is lower, and warns', () => {
    const plan = planImport(parsed({ summary: [{ name: 'ווסט', stock: 1 }] }), state());
    expect(plan.items.find((i) => i.name === 'ווסט')?.stock).toBe(2);
    expect(plan.problems.some((x) => x.level === 'warning' && x.text.includes('הוגדרה 2'))).toBe(true);
  });

  it('never changes the stock of an item that exists, and blocks when the shelf cannot cover the file', () => {
    const covered = planImport(parsed(), state({ items: new Map([['ווסט', { id: 'i1', stockQty: 50, heldQty: 0, sortOrder: 10 }]]) }));
    expect(covered.items.find((i) => i.name === 'ווסט')).toMatchObject({ isNew: false, stock: 50, existingId: 'i1' });
    expect(covered.problems.filter((p) => p.level === 'blocking')).toEqual([]);
    const short = planImport(parsed(), state({ items: new Map([['ווסט', { id: 'i1', stockQty: 5, heldQty: 4, sortOrder: 10 }]]) }));
    expect(short.problems).toContainEqual(expect.objectContaining({ level: 'blocking', text: expect.stringContaining('פנויים 1') }));
  });
});

describe('the רס"פים', () => {
  const block = (company: string, ...rasapNames: (string | null)[]) => ({
    sheet: 'רספים',
    title: `${company} · ${rasapNames.join(', ')}`,
    company,
    rasapNames: rasapNames.filter((n): n is string => n !== null),
    lines: [{ item: 'שולחן', quantity: 3, note: 'נלקח על ידי הסמל' }],
  });

  it('adds his unit equipment to his own list and names him the company’s רס"פ', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'אלון חגי')] }), state());
    expect(plan.rasaps).toEqual([{ company: 'A', name: 'אלון חגי', soldierId: 's3', soldierKey: null, willSet: true }]);
    expect(plan.soldiers.find((s) => s.soldierId === 's3')?.lines).toEqual([{ item: 'שולחן', quantity: 3, note: 'נלקח על ידי הסמל' }]);
  });

  it('adds it to what he already holds as a soldier, when he is on the company tab too', () => {
    const p = parsed({
      companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: [row('אלון חגי', '333', [['ווסט', 1]])] }],
      rasapBlocks: [block('פלוגה א', 'אלון חגי')],
    });
    const mine = planImport(p, state()).soldiers.find((s) => s.soldierId === 's3');
    expect(mine?.lines.map((l) => [l.item, l.quantity])).toEqual([['ווסט', 1], ['שולחן', 3]]);
  });

  it('finds him by first name when only one soldier of the company has it', () => {
    expect(planImport(parsed({ rasapBlocks: [block('פלוגה א', 'אלון')] }), state()).rasaps[0]?.soldierId).toBe('s3');
  });

  it('says who the candidates are when a first name fits several soldiers, so the file can name him in full', () => {
    const twins = state({ soldiers: [soldier('a', 'מעיין', 'לוי', '1'), soldier('b', 'מעיין', 'שמיר', '2')] });
    const warning = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'מעיין')] }), twins).problems.find((x) => x.text.includes('מעיין'));
    expect(warning?.text).toContain('מעיין לוי');
    expect(warning?.text).toContain('מעיין שמיר');
    expect(warning?.text).toContain('השם המלא');
  });

  it('warns and skips his equipment when he cannot be found, or the name is ambiguous', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'איתי')] }), state());
    expect(plan.rasaps[0]).toMatchObject({ soldierId: null, willSet: false });
    expect(plan.problems.some((x) => x.level === 'warning' && x.text.includes('איתי'))).toBe(true);
    const twins = state({ soldiers: [soldier('a', 'אלון', 'חגי', '1'), soldier('b', 'אלון', 'לוי', '2')] });
    expect(planImport(parsed({ rasapBlocks: [block('פלוגה א', 'אלון')] }), twins).rasaps[0]?.soldierId).toBeNull();
  });

  it('names him in addition to a רס"פ the company already has, since a company may have several', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'אלון חגי')] }), state({ rasaps: new Map([['A', new Set(['s1'])]]) }));
    expect(plan.rasaps[0]).toMatchObject({ soldierId: 's3', willSet: true });
    expect(plan.soldiers.find((x) => x.soldierId === 's3')?.lines).toHaveLength(1);
  });

  it('does not name him again when he already is one', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'אלון חגי')] }), state({ rasaps: new Map([['A', new Set(['s3'])]]) }));
    expect(plan.rasaps[0]).toMatchObject({ soldierId: 's3', willSet: false });
  });

  it('names every רס"פ the block lists, puts the equipment on the first one found, and says so', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', 'איתי', 'אלון חגי', 'רון לוי')] }), state());
    expect(plan.rasaps.map((r) => [r.name, r.soldierId, r.willSet])).toEqual([
      ['איתי', null, false],
      ['אלון חגי', 's3', true],
      ['רון לוי', 's2', true],
    ]);
    expect(plan.soldiers.find((x) => x.soldierId === 's3')?.lines).toHaveLength(1);
    expect(plan.soldiers.find((x) => x.soldierId === 's2')).toBeUndefined();
    expect(plan.problems.some((x) => x.text.includes('כמה רס"פים'))).toBe(true);
  });

  it('skips a block with equipment but no name, and a company the app does not have', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('רפואה', null), block('פלוגה ז', 'מישהו')] }), state());
    expect(plan.rasaps).toEqual([{ company: 'MED', name: null, soldierId: null, soldierKey: null, willSet: false }]);
    expect(plan.problems.filter((p) => p.level === 'warning').length).toBeGreaterThanOrEqual(2);
  });
});

describe('creating what the file needs and the app lacks', () => {
  const block = (company: string, names: string[], lines: [string, number][] = [['שולחן', 3]]) => ({
    sheet: 'רספים',
    title: `${company} · ${names.join(', ')}`,
    company,
    rasapNames: names,
    lines: lines.map(([item, quantity]) => ({ item, quantity, note: null })),
  });
  const create = { createMissing: true };

  it('does nothing of the kind unless asked: the block is left out and said so', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', ['סלאח'])] }), state());
    expect(plan.newCompanies).toEqual([]);
    expect(plan.soldiers.some((s) => s.create)).toBe(false);
    expect(plan.totals).toMatchObject({ companiesCreated: 0, soldiersCreated: 0 });
  });

  it('makes a stand-in רס"פ, named as the sheet names him, for a name that matches no soldier', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', ['סלאח'])] }), state(), create);
    const made = plan.soldiers.find((s) => s.create);
    expect(made?.create).toEqual({ company: 'A', firstName: 'סלאח', lastName: TEMP_RASAP_LAST, kind: 'standIn' });
    expect(made?.lines).toEqual([{ item: 'שולחן', quantity: 3, note: null }]);
    expect(plan.rasaps).toEqual([{ company: 'A', name: 'סלאח', soldierId: null, soldierKey: made?.key, willSet: true }]);
    expect(plan.totals).toMatchObject({ soldiersCreated: 1, soldiersImport: 2 });
  });

  it('makes one for a first name that fits several soldiers too, rather than guessing which', () => {
    const twins = state({ soldiers: [soldier('a', 'מעיין', 'לוי', '1'), soldier('b', 'מעיין', 'שמיר', '2')] });
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', ['מעיין'])] }), twins, create);
    expect(plan.soldiers.find((s) => s.create)?.create).toMatchObject({ firstName: 'מעיין', lastName: TEMP_RASAP_LAST });
    expect(plan.soldiers.find((s) => s.soldierId === 'a' || s.soldierId === 'b')).toBeUndefined();
  });

  it('makes one for a block that names nobody, called רס"פ and the company, so a company-level ledger has a holder', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('רפואה', [], [['צר"פ', 34]])] }), state(), create);
    expect(plan.soldiers.find((s) => s.create)?.create).toEqual({ company: 'MED', firstName: 'רס"פ', lastName: 'רפואה', kind: 'standIn' });
    expect(plan.totals.soldiersCreated).toBe(1);
  });

  it('creates a company the file names that the app does not have, and puts the block in it', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('רבנות', ['אפרים'])] }), state(), create);
    expect(plan.newCompanies).toEqual([{ key: 'רבנות', name: 'רבנות' }]);
    expect(plan.soldiers.find((s) => s.create)?.create).toEqual({ company: 'new:רבנות', firstName: 'אפרים', lastName: TEMP_RASAP_LAST, kind: 'standIn' });
    expect(plan.problems.some((p) => p.text.includes('רבנות'))).toBe(false);
    expect(plan.totals).toMatchObject({ companiesCreated: 1, soldiersCreated: 1 });
  });

  it('reuses a stand-in an earlier import made, never making a second one', () => {
    const had = state({ soldiers: [...state().soldiers, soldier('t1', 'סלאח', TEMP_RASAP_LAST, null, 'A', true)] });
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', ['סלאח'])] }), had, create);
    expect(plan.soldiers.some((s) => s.create)).toBe(false);
    expect(plan.rasaps).toEqual([{ company: 'A', name: 'סלאח', soldierId: 't1', soldierKey: null, willSet: true }]);
    expect(plan.soldiers.find((s) => s.soldierId === 't1')?.status).toBe('has-equipment');
  });

  it('still finds a real soldier by name and creates nobody for him', () => {
    const plan = planImport(parsed({ rasapBlocks: [block('פלוגה א', ['אלון חגי'])] }), state(), create);
    expect(plan.soldiers.some((s) => s.create)).toBe(false);
    expect(plan.rasaps[0]).toMatchObject({ soldierId: 's3', willSet: true });
  });

  it('does not create a company for a company TAB: soldiers are found by their number, and a missing tab still blocks', () => {
    const p = parsed({ companyTabs: [{ sheet: 'פלוגה ד', columns: [], soldiers: [] }] });
    const plan = planImport(p, state(), create);
    expect(plan.newCompanies).toEqual([]);
    expect(plan.problems.some((x) => x.level === 'blocking')).toBe(true);
  });

  it('holds the whole block’s equipment in the totals, where leaving it out kept it out', () => {
    const blocks = [block('פלוגה א', ['סלאח'], [['שולחן', 3], ['ווסט', 2]])];
    const without = planImport(parsed({ rasapBlocks: blocks }), state());
    const withMade = planImport(parsed({ rasapBlocks: blocks }), state(), create);
    expect(withMade.totals.units - without.totals.units).toBe(5);
  });
});

describe('creating the soldiers of a company tab who are not in the app', () => {
  const tab = (rows: ReturnType<typeof row>[]) => parsed({ companyTabs: [{ sheet: 'פלוגה א', columns: ['ווסט'], soldiers: rows }] });
  const stranger = { ...row('שלמה אברמס', '8501006', [['ווסט', 2]]), phone: '052-1' };
  const both = { createMissing: true, createSoldiers: true };

  it('leaves him out, and reports him, unless asked', () => {
    const plan = planImport(tab([stranger]), state(), { createMissing: true });
    expect(plan.soldiers[0]).toMatchObject({ status: 'unmatched', create: null });
    expect(plan.totals).toMatchObject({ soldiersCreated: 0, soldiersUnmatched: 1 });
  });

  it('makes him from the sheet’s name, number and phone, in his company', () => {
    const plan = planImport(tab([stranger]), state(), both);
    expect(plan.soldiers[0]?.create).toEqual({ company: 'A', firstName: 'שלמה', lastName: 'אברמס', personalNumber: '8501006', phone: '052-1', kind: 'soldier' });
    expect(plan.soldiers[0]).toMatchObject({ status: 'import', soldierId: null });
    expect(plan.totals).toMatchObject({ soldiersCreated: 1, standInsCreated: 0, soldiersUnmatched: 0, units: 2 });
  });

  it('puts everything after the first word into the last name, and a single word in both', () => {
    const plan = planImport(tab([{ ...row('איתי דה רוס', '9', [['ווסט', 1]]), phone: null }, { ...row('מדונה', null, [['ווסט', 1]]), phone: null }]), state(), both);
    expect(plan.soldiers.map((x) => x.create && [x.create.firstName, x.create.lastName])).toEqual([['איתי', 'דה רוס'], ['מדונה', 'מדונה']]);
  });

  it('makes nobody for a soldier the app has, nor for one with nothing on his row', () => {
    const plan = planImport(tab([row('דנה כהן', '111', [['ווסט', 1]]), row('אין ציוד', '555', [])]), state(), both);
    expect(plan.soldiers.some((x) => x.create)).toBe(false);
  });

  it('merges a soldier who is on the sheet twice, by his number', () => {
    const plan = planImport(tab([stranger, { ...stranger, row: 9 }]), state(), both);
    expect(plan.soldiers.filter((x) => x.create)).toHaveLength(1);
    expect(plan.soldiers.find((x) => x.create)?.lines).toEqual([{ item: 'ווסט', quantity: 4, note: null }]);
  });

  it('counts the stand-ins and the soldiers apart', () => {
    const blocks = [{ sheet: 'רספים', title: 'פלוגה א · רס״פ סלאח', company: 'פלוגה א', rasapNames: ['סלאח'], lines: [{ item: 'שולחן', quantity: 3, note: null }] }];
    const plan = planImport({ ...tab([stranger]), rasapBlocks: blocks }, state(), both);
    expect(plan.totals).toMatchObject({ soldiersCreated: 2, standInsCreated: 1 });
  });
});
