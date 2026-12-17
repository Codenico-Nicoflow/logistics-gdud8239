import { useMemo, useState } from 'react';
import { useIntakeRecordsQuery } from '../../lib/api';
import { EmptyState, formatDateTime, Panel, Select, Serial, Spinner, Tag, TableScroll, Td, Th, TextField } from '../../components/ui';
import { he } from '../../i18n/he';
import { addDays, todayIso } from '../../lib/dates';
import type { IntakeRecord, IntakeRecordKind } from '../../lib/types';

type RangeKey = 'today' | 'yesterday' | 'week' | 'custom';
const RANGES: RangeKey[] = ['today', 'yesterday', 'week', 'custom'];
const KINDS: IntakeRecordKind[] = ['INTAKE', 'ADD_TO_STOCK', 'ADD_INSTANCE', 'TO_REPAIR', 'FROM_REPAIR'];
/** The API returns at most this many; a full page means older rows were cut off. */
const API_CAP = 1000;

const KIND_TONE: Record<IntakeRecordKind, 'field' | 'brass' | 'oxide'> = {
  INTAKE: 'field',
  ADD_TO_STOCK: 'field',
  ADD_INSTANCE: 'field',
  TO_REPAIR: 'oxide',
  FROM_REPAIR: 'brass',
};

/**
 * The armory's stock log, apart from תנועות נשקיה (which is only what a soldier signs or hands back): equipment received,
 * a מסד counted into מצבה, and a מסד going to or coming back from repair. Same range picker as the daily movements so the
 * two read alike.
 */
export function IntakeLogPage() {
  const [range, setRange] = useState<RangeKey>('week');
  const [customFrom, setCustomFrom] = useState(todayIso());
  const [customTo, setCustomTo] = useState('');
  const [kind, setKind] = useState<IntakeRecordKind | ''>('');
  const [q, setQ] = useState('');

  const today = todayIso();
  const { from, to } = useMemo(() => {
    if (range === 'today') return { from: today, to: today };
    if (range === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
    if (range === 'custom') return { from: customFrom, to: customTo || customFrom };
    return { from: addDays(today, -6), to: today };
  }, [range, today, customFrom, customTo]);

  const { data, isLoading } = useIntakeRecordsQuery({ from, to, ...(kind ? { kind } : {}) });
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = data ?? [];
    return needle
      ? all.filter((r) => r.itemNameSnapshot.toLowerCase().includes(needle) || (r.serial ?? '').toLowerCase().includes(needle))
      : all;
  }, [data, q]);

  const t = he.intakeLog;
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
            <div className="flex overflow-hidden rounded-ctl border border-rule-strong">
              {RANGES.map((key) => (
                <button
                  key={key}
                  onClick={() => setRange(key)}
                  className={`h-11 px-4 text-body font-semibold transition-colors ${
                    range === key ? 'bg-field text-white' : 'bg-card-raised text-ink-soft hover:bg-card'
                  }`}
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
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-3">
          <TextField label={he.common.search} value={q} onChange={setQ} className="sm:col-span-2" />
          <Select
            label={t.kind}
            value={kind}
            onChange={setKind}
            options={[{ value: '', label: t.allKinds }, ...KINDS.map((k) => ({ value: k, label: t.kinds[k] }))]}
          />
        </div>
      </Panel>

      <Panel action={<span className="text-meta text-graphite">{t.eventCount(rows.length)}</span>}>
        {isLoading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t.none}</EmptyState>
        ) : (
          <>
            {(data?.length ?? 0) >= API_CAP && <p className="border-b border-rule px-4 py-2 text-meta text-graphite">{t.capped}</p>}
            <ul className="divide-y divide-rule sm:hidden">
              {rows.map((r) => (
                <li key={r.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-body font-semibold">{r.itemNameSnapshot}</span>
                    <KindTag record={r} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 text-meta text-graphite">
                    {r.serial ? <Serial value={r.serial} /> : <span>{`${t.quantity} ${r.quantity}`}</span>}
                    <span>{formatDateTime(r.at)}</span>
                    <span>{r.actorName}</span>
                  </div>
                  {r.notes && <div className="text-meta text-ink-soft">{r.notes}</div>}
                </li>
              ))}
            </ul>
            <div className="hidden sm:block">
              <TableScroll>
                <table className="row-hover w-full">
                  <thead>
                    <tr>
                      <Th>{t.when}</Th>
                      <Th>{t.kind}</Th>
                      <Th>{t.item}</Th>
                      <Th>{t.serial}</Th>
                      <Th numeric>{t.quantity}</Th>
                      <Th>{t.by}</Th>
                      <Th>{t.notes}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <Td className="whitespace-nowrap text-meta text-graphite">{formatDateTime(r.at)}</Td>
                        <Td><KindTag record={r} /></Td>
                        <Td className="font-semibold">{r.itemNameSnapshot}</Td>
                        <Td>{r.serial ? <Serial value={r.serial} /> : <span className="text-graphite">—</span>}</Td>
                        <Td numeric>{r.quantity}</Td>
                        <Td>{r.actorName}</Td>
                        <Td className="text-meta text-graphite">{r.notes ?? ''}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function KindTag({ record }: { record: IntakeRecord }) {
  return <Tag tone={KIND_TONE[record.kind]}>{he.intakeLog.kinds[record.kind]}</Tag>;
}
