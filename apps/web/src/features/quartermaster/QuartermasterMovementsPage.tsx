import { useMemo, useState, type CSSProperties } from 'react';
import { useQmLogQuery } from '../../lib/api';
import { EmptyState, Panel, Select, Skeleton, Tag, TextField } from '../../components/ui';
import { he } from '../../i18n/he';
import { addDays, todayIso } from '../../lib/dates';
import type { QmLogRow, QmMovementKind } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';

const t = he.quartermaster.movements;
const PAGE_SIZE = 500;

type RangeKey = 'today' | 'yesterday' | 'week' | 'custom';
const RANGES: RangeKey[] = ['today', 'yesterday', 'week', 'custom'];
const KINDS: QmMovementKind[] = ['INTAKE', 'WRITE_OFF', 'ISSUE', 'RETURN', 'OPENING'];

/** Israel's day, not UTC's: a movement at 23:30 belongs to that evening's day, not tomorrow's. */
function localDayKey(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
}

function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

const formatTime = (iso: string): string => new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

const toneOf = (kind: QmMovementKind): 'field' | 'oxide' | 'neutral' | 'brass' =>
  kind === 'INTAKE' || kind === 'ISSUE' ? 'field' : kind === 'WRITE_OFF' ? 'oxide' : kind === 'RETURN' ? 'neutral' : 'brass';

/**
 * The אפסנאות movement report: the same shape as the armory's דוח תנועות, over its own movements. Every קליטה, גריעה,
 * ניפוק and החזרה, grouped by the day it happened, newest first. Read-only.
 */
export function QuartermasterMovementsPage() {
  const { options: companyOptions } = useCompanies();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<QmMovementKind | ''>('');
  const [company, setCompany] = useState('');
  const [range, setRange] = useState<RangeKey>('today');
  const [customFrom, setCustomFrom] = useState(todayIso());
  const [customTo, setCustomTo] = useState('');

  // Recomputed each render, so a page left open past midnight rolls over instead of showing yesterday.
  const today = todayIso();
  const { from, to } = useMemo(() => {
    if (range === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
    if (range === 'week') return { from: addDays(today, -6), to: today };
    if (range === 'custom') return { from: customFrom, to: customTo || customFrom };
    return { from: today, to: today };
  }, [range, today, customFrom, customTo]);

  const { data, isLoading } = useQmLogQuery({
    ...(q ? { q } : {}),
    ...(kind ? { kind } : {}),
    ...(company ? { company } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    take: PAGE_SIZE,
  });

  const days = useMemo(() => {
    const byDay = new Map<string, QmLogRow[]>();
    for (const row of data?.rows ?? []) {
      const key = localDayKey(row.at);
      byDay.set(key, [...(byDay.get(key) ?? []), row]);
    }
    return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [data]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>

      <Panel>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 border-b border-rule px-4 py-4">
          <div>
            <span className="mb-1 block text-meta font-semibold text-ink-soft">{he.dailyMovements.range}</span>
            <div role="tablist" className="flex overflow-hidden rounded-ctl border border-rule-strong">
              {RANGES.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={range === key}
                  onClick={() => setRange(key)}
                  className={`h-11 px-3 text-body font-semibold transition-colors sm:px-4 ${range === key ? 'bg-field text-white' : 'bg-card-raised text-ink-soft hover:bg-card'}`}
                >
                  {he.dailyMovements[key === 'week' ? 'lastWeek' : key === 'custom' ? 'pickDate' : key]}
                </button>
              ))}
            </div>
          </div>
          {range === 'custom' && (
            <>
              <TextField label={he.dailyMovements.date} value={customFrom} onChange={setCustomFrom} type="date" required className="w-[calc(50%-0.5rem)] sm:w-44" />
              <TextField label={he.dailyMovements.untilDate} value={customTo} onChange={setCustomTo} type="date" className="w-[calc(50%-0.5rem)] sm:w-44" />
            </>
          )}
        </div>
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label={he.common.search} value={q} onChange={setQ} placeholder={t.searchPlaceholder} className="lg:col-span-2" />
          <Select
            label={t.kind}
            value={kind}
            onChange={setKind}
            options={[{ value: '', label: t.allKinds }, ...KINDS.map((k) => ({ value: k, label: he.quartermaster.kind[k] }))]}
          />
          <Select label={t.company} value={company} onChange={setCompany} options={[{ value: '', label: t.allCompanies }, ...companyOptions]} />
        </div>
      </Panel>

      {isLoading ? (
        <Skeleton />
      ) : days.length === 0 ? (
        <Panel>
          <EmptyState>{t.none}</EmptyState>
        </Panel>
      ) : (
        <div className="space-y-4">
          {days.map(([day, rows], i) => (
            <DayCard key={day} day={day} rows={rows} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}

function DayCard({ day, rows, index }: { day: string; rows: QmLogRow[]; index: number }) {
  const { nameOf } = useCompanies();
  return (
    <section className="qm-row" style={{ '--i': Math.min(index, 8) } as CSSProperties}>
      <Panel title={formatDay(day)} action={<span className="text-meta text-graphite">{t.eventCount(rows.length)}</span>}>
        <ul className="divide-y divide-rule">
          {rows.map((m) => (
            <li key={m.id} className="space-y-1 px-4 py-2.5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Tag tone={toneOf(m.kind)}>{he.quartermaster.kind[m.kind]}</Tag>
                  <span className="font-semibold">
                    {m.itemName}
                    <span className="text-meta font-normal text-graphite tabular-nums"> ×{m.quantity}</span>
                  </span>
                  {m.soldierName && (
                    <span className="text-meta">
                      {m.soldierName}
                      {m.company && <span className="text-graphite"> · {nameOf(m.company)}</span>}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-meta text-graphite">
                  <span className="whitespace-nowrap tabular-nums">{formatTime(m.at)}</span>
                  <span>·</span>
                  <span className="font-semibold text-ink-soft">{m.performedBy}</span>
                </div>
              </div>
              {(m.reason || m.formId) && (
                <div className="flex flex-wrap items-center gap-x-3 text-meta text-graphite">
                  {m.reason && <span>{m.reason}</span>}
                  {m.formId && m.formNo !== null && (
                    <a href={`/api/quartermaster/forms/${m.formId}/print`} target="_blank" rel="noreferrer" className="font-semibold text-field hover:underline">
                      {t.form(m.formNo)} · {t.openForm}
                    </a>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}
