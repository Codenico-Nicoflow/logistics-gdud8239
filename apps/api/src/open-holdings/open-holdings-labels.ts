import type { OpenHoldingsReport, OpenHoldingsWorld } from './open-holdings.types';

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
