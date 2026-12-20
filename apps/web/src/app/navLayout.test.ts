import { describe, expect, it } from 'vitest';
import type { ModuleState, Role } from '../lib/types';
import { addressOf, defaultPathFor, HUBS, LEGACY_REDIRECTS, visibleBooks, visibleHubs, visibleTabs, type TabId, type Viewer } from './navConfig';

const MODULES: ModuleState = { companySplit: true, attendance: true, kits: true, quartermaster: true };
const viewer = (role: Role, armoryAccess: boolean, quartermasterAccess: boolean, modules: Partial<ModuleState> = {}): Viewer => ({
  role,
  isPlatformAdmin: false,
  modules: { ...MODULES, ...modules },
  canChangeModules: false,
  armoryAccess,
  quartermasterAccess,
});
const tabsOf = (hubId: string, v: Viewer): TabId[] => {
  const hub = HUBS.find((h) => h.id === hubId);
  return hub ? visibleTabs(hub, v).map((t) => t.id) : [];
};

describe('where the אפסנאות sits beside the armory', () => {
  const admin = viewer('admin', true, true);

  it('puts the אפסנאות summary and movements in דוחות next to the armory’s, so each can be found where its twin is', () => {
    expect(tabsOf('reports', admin)).toEqual(['summary', 'companySplit', 'counts', 'dailyMovements', 'intakeLog', 'openHoldings', 'qmSummary', 'qmMovements', 'qmOpenHoldings']);
  });

  it('puts the אפסנאות catalog and stock in ציוד next to the armory’s', () => {
    expect(tabsOf('equipment', admin)).toEqual(['catalog', 'intake', 'kits', 'naming', 'qmCatalog']);
  });

  it('leaves the אפסנאות entry with the daily work only', () => {
    expect(tabsOf('quartermaster', admin)).toEqual(['qmIssue', 'qmGrid', 'qmRasaps', 'qmImport']);
  });

  it('gives each pair labels that say which world they are about', () => {
    const labels = new Map(HUBS.flatMap((h) => h.tabs.map((t) => [t.id, t.label] as const)));
    for (const id of ['summary', 'counts', 'dailyMovements', 'intakeLog', 'openHoldings', 'catalog', 'intake'] as const) expect(labels.get(id), id).toContain('נשקיה');
    for (const id of ['qmSummary', 'qmMovements', 'qmOpenHoldings', 'qmCatalog'] as const) expect(labels.get(id), id).toContain('אפסנאות');
  });

  it('shows a logistics user who has only אפסנאות its own tabs in דוחות and ציוד, and none of the armory’s', () => {
    const qm = viewer('logistics', false, true);
    expect(tabsOf('reports', qm)).toEqual(['qmSummary', 'qmMovements', 'qmOpenHoldings']);
    expect(tabsOf('equipment', qm)).toEqual(['qmCatalog']);
    expect(visibleHubs(qm).map((h) => h.id)).toContain('equipment');
  });

  it('does not show a user who works only in אפסנאות the נשקיה entry at all, nor anything else that is only the armory’s', () => {
    const qm = viewer('logistics', false, true);
    expect(tabsOf('issue', qm)).toEqual([]);
    expect(visibleHubs(qm).map((h) => h.id)).not.toContain('issue');
    const ids = HUBS.flatMap((h) => visibleTabs(h, qm).map((t) => t.id));
    for (const id of ['issue', 'documents', 'ifsun', 'summary', 'companySplit', 'counts', 'dailyMovements', 'intakeLog', 'catalog', 'intake'] as const) expect(ids).not.toContain(id);
  });

  it('shows a user who has both worlds, and an admin, the נשקיה entry with all its tabs', () => {
    expect(tabsOf('issue', viewer('logistics', true, true))).toEqual(['issue', 'documents', 'ifsun', 'attention']);
    expect(tabsOf('issue', viewer('admin', false, false))).toEqual(['issue', 'documents', 'ifsun', 'attention', 'armoryImport']);
  });

  it('shows a logistics user who has only the armory none of the אפסנאות tabs, and an unchanged ציוד', () => {
    const armory = viewer('logistics', true, false);
    const ids = HUBS.flatMap((h) => visibleTabs(h, armory).map((t) => t.id));
    for (const id of ['qmSummary', 'qmMovements', 'qmCatalog', 'qmIssue'] as const) expect(ids).not.toContain(id);
    expect(tabsOf('equipment', armory)).toEqual([]);
  });

  it('hides the אפסנאות tabs everywhere while the module is off', () => {
    const off = viewer('admin', true, true, { quartermaster: false });
    const ids = HUBS.flatMap((h) => visibleTabs(h, off).map((t) => t.id));
    for (const id of ['qmSummary', 'qmMovements', 'qmCatalog', 'qmIssue', 'qmGrid', 'qmRasaps', 'qmImport'] as const) expect(ids).not.toContain(id);
    expect(tabsOf('reports', off)).toEqual(['summary', 'companySplit', 'counts', 'dailyMovements', 'intakeLog', 'openHoldings']);
  });
});

describe('landing', () => {
  it('sends logistics to ניפוק of the armory, and a user with only אפסנאות to its ניפוק', () => {
    expect(defaultPathFor(viewer('logistics', true, false))).toBe(addressOf('issue'));
    expect(defaultPathFor(viewer('logistics', false, true))).toBe(addressOf('qmIssue'));
  });

  it('still falls back to the screen every role has when nothing else is open', () => {
    expect(defaultPathFor(viewer('logistics', false, false))).toBe(addressOf('security'));
    expect(defaultPathFor(viewer('COMPANY_CMDR', true, false, { companySplit: false }))).toBe(addressOf('security'));
  });
});

describe('old addresses', () => {
  it('still lead to the אפסנאות catalog and summary after they moved', () => {
    expect(LEGACY_REDIRECTS['/quartermaster/catalog']).toBe('qmCatalog');
    expect(LEGACY_REDIRECTS['/quartermaster/summary']).toBe('qmSummary');
    expect(addressOf('qmCatalog')).toBe('/equipment/qm-catalog');
    expect(addressOf('qmSummary')).toBe('/reports/qm-summary');
  });
});

describe('דוחות as two books with chips', () => {
  const reports = HUBS.find((h) => h.id === 'reports');
  const booksOf = (v: Viewer): Record<string, TabId[]> =>
    Object.fromEntries(visibleBooks(reports!, v).map((b) => [b.book.id, b.tabs.map((t) => t.id)]));

  it('gives an admin one book per world, each holding its own reports', () => {
    expect(booksOf(viewer('admin', true, true))).toEqual({
      armory: ['summary', 'companySplit', 'counts', 'dailyMovements', 'intakeLog', 'openHoldings'],
      quartermaster: ['qmSummary', 'qmMovements', 'qmOpenHoldings'],
    });
  });

  it('gives a user of only one world only that book', () => {
    expect(Object.keys(booksOf(viewer('logistics', false, true)))).toEqual(['quartermaster']);
    expect(Object.keys(booksOf(viewer('logistics', true, false)))).toEqual(['armory']);
  });

  it('drops a book whose reports are all switched off, and a chip whose module is off', () => {
    expect(booksOf(viewer('admin', true, true, { quartermaster: false, companySplit: false }))).toEqual({
      armory: ['summary', 'counts', 'dailyMovements', 'intakeLog', 'openHoldings'],
    });
  });

  it('leaves a סמג"ד with the single report it may open', () => {
    expect(booksOf(viewer('SAMGAD', true, false))).toEqual({ armory: ['companySplit'] });
  });

  it('keeps every report on its own address, so old links and bookmarks work', () => {
    expect(addressOf('summary')).toBe('/reports');
    expect(addressOf('counts')).toBe('/reports/counts');
    expect(addressOf('qmMovements')).toBe('/reports/qm-movements');
  });

  it('gives every chip a short label, since the book above already names the world', () => {
    for (const tab of reports!.tabs) expect(tab.chip, tab.id).toBeTruthy();
  });
});
