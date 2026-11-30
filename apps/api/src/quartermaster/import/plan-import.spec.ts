import { describe, expect, it } from 'vitest';
import { planImport, type ImportState } from './plan-import';
import type { ParsedWorkbook } from './parse-workbook';

const soldier = (id: string, firstName: string, lastName: string, personalNumber: string | null, company = 'A', hasForm = false) => ({ id, firstName, lastName, personalNumber, company, hasForm });

const state = (over: Partial<ImportState> = {}): ImportState => ({
  companies: new Map([['פלוגה א', 'A'], ['רפואה', 'MED']]),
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
    expect(plan.soldiers).toEqual([{ company: 'A', name: 'דנה כהן', soldierId: 's1', status: 'import', lines: [{ item: 'ווסט', quantity: 2, note: null }] }]);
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

describe('the catalog', () => {
  it('creates every item the file names, with מצבה from the summary, and marks the grid columns', () => {
    const plan = planImport(parsed(), state());
    expect(plan.items).toEqual([
      { name: 'ווסט', stock: 10, isNew: true, showInGrid: true, existingId: null, sortOrder: 10 },
      { name: 'שולחן', stock: 0, isNew: true, showInGrid: false, existingId: null, sortOrder: 20 },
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

  it('raises a new item’s מצבה to what the file hands out when the sheet’s figure is lower, and warns', () => {
    const plan = planImport(parsed({ summary: [{ name: 'ווסט', stock: 1 }] }), state());
    expect(plan.items.find((i) => i.name === 'ווסט')?.stock).toBe(2);
    expect(plan.problems.some((x) => x.level === 'warning' && x.text.includes('הוגדרה 2'))).toBe(true);
  });

  it('never changes the stock of an item that exists, and blocks when the shelf cannot cover the file', () => {
    const covered = planImport(parsed(), state({ items: new Map([['ווסט', { id: 'i1', stockQty: 50, heldQty: 0 }]]) }));
    expect(covered.items.find((i) => i.name === 'ווסט')).toMatchObject({ isNew: false, stock: 50, existingId: 'i1' });
    expect(covered.problems.filter((p) => p.level === 'blocking')).toEqual([]);
    const short = planImport(parsed(), state({ items: new Map([['ווסט', { id: 'i1', stockQty: 5, heldQty: 4 }]]) }));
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
    expect(plan.rasaps).toEqual([{ company: 'A', name: 'אלון חגי', soldierId: 's3', willSet: true }]);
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
    expect(plan.rasaps).toEqual([{ company: 'MED', name: null, soldierId: null, willSet: false }]);
    expect(plan.problems.filter((p) => p.level === 'warning').length).toBeGreaterThanOrEqual(2);
  });
});
