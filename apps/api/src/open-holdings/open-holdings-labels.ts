import type { CombinedOpenHoldings, OpenHoldingsReport, OpenHoldingsWorld } from './open-holdings.types';

export const WORLD_LABEL: Record<OpenHoldingsWorld, string> = { armory: 'נשקיה', quartermaster: 'אפסנאות' };

export const stampOf = (iso: string): string =>
  new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Companies that have something to show: the one asked for, or every one with at least one soldier still signed. */
export function companiesWithHoldings(report: OpenHoldingsReport): { code: string; name: string }[] {
  const used = new Set(report.soldiers.map((s) => s.company));
  return report.companies.filter((c) => (report.company ? c.code === report.company : used.has(c.code)));
}

/** A name for a download that survives a header: ASCII only, and the company code rather than its Hebrew name. */
export function fileNameOf(report: OpenHoldingsReport, ext: 'pdf' | 'xlsx', day: string): string {
  return `open-holdings-${report.world}-${report.company || 'all'}-${day}.${ext}`.replace(/[^A-Za-z0-9._-]/g, '_');
}

/** A soldier as the combined file draws him: once, with what he holds in each world (null: nothing there). */
export type CombinedSoldier = {
  id: string;
  name: string;
  personalNumber: string | null;
  company: string;
  isActive: boolean;
  armory: OpenHoldingsReport['soldiers'][number] | null;
  quartermaster: OpenHoldingsReport['soldiers'][number] | null;
};

/** The union of both worlds' soldiers, by id, in the order the armory report already sorted them (then the rest). */
export function combineSoldiers(both: CombinedOpenHoldings): CombinedSoldier[] {
  const byId = new Map<string, CombinedSoldier>();
  const put = (world: OpenHoldingsWorld, report: OpenHoldingsReport): void => {
    for (const s of report.soldiers) {
      const row = byId.get(s.id) ?? { id: s.id, name: s.name, personalNumber: s.personalNumber, company: s.company, isActive: s.isActive, armory: null, quartermaster: null };
      row[world] = s;
      byId.set(s.id, row);
    }
  };
  put('armory', both.armory);
  put('quartermaster', both.quartermaster);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));
}
