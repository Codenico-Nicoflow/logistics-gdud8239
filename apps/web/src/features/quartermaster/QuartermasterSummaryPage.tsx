import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useMeQuery, useQmCountQuery, useQmCountsQuery, useQmSummaryQuery, useSaveQmCountMutation } from '../../lib/api';
import { apiErrorMessage, Button, EmptyState, formatDateTime, Modal, Panel, SearchField, Skeleton, Spinner, Tag, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { QmSummaryRow } from '../../lib/types';
import { countedValue, EMPTY_DRAFT, loadCountDraft, saveCountDraft, type CountDraft } from './qmCountDraft';

const t = he.quartermaster.summary;

const shortDate = (iso: string): string => new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });

/** Negative is missing, positive a surplus, zero is as the books say. */
export function GapChip({ gap }: { gap: number }) {
  return gap === 0 ? <Tag tone="field">{t.ok}</Tag> : gap < 0 ? <Tag tone="oxide">{t.missing(-gap)}</Tag> : <Tag tone="brass">{t.surplus(gap)}</Tag>;
}

/** What the sheet's gap column says: counted + held − stock. */
const gapOf = (row: QmSummaryRow, counted: number): number => counted + row.heldQty - row.stockQty;

/**
 * The מסכם and the ספירה. The sheet's table, but the yellow column is saved as a count with a history. Counting never
 * moves the stock; a gap is put right with a קליטה or a גריעה, so every correction has its own reason.
 */
export function QuartermasterSummaryPage() {
  const [view, setView] = useState<'count' | 'history'>('count');
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>
      <div role="tablist" className="inline-flex rounded-full border border-rule-strong bg-card-raised p-1">
        {(['count', 'history'] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`min-h-10 rounded-full px-5 text-body font-semibold transition-[background-color,color] duration-200 motion-reduce:transition-none ${view === v ? 'bg-field text-white shadow-lift' : 'text-ink-soft hover:text-ink'}`}
          >
            {v === 'count' ? t.viewCount : t.viewHistory}
          </button>
        ))}
      </div>
      {view === 'count' ? <CountView /> : <History />}
    </div>
  );
}

function CountView() {
  const summary = useQmSummaryQuery();
  const me = useMeQuery();
  const scope = me.data ? `${me.data.user.battalionId}:${me.data.user.id}` : null;
  const [draft, setDraft] = useState<CountDraft>(EMPTY_DRAFT);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [save, { isLoading }] = useSaveQmCountMutation();
  const toast = useToast();

  // Read once the person is known, then written back on every change.
  useEffect(() => {
    if (scope && loadedFor !== scope) {
      setDraft(loadCountDraft(scope));
      setLoadedFor(scope);
    }
  }, [scope, loadedFor]);
  useEffect(() => {
    if (scope && loadedFor === scope) saveCountDraft(scope, draft);
  }, [scope, loadedFor, draft]);

  const rows = useMemo(() => {
    const all = summary.data?.rows ?? [];
    const q = normalizeSearch(query);
    return q ? all.filter((r) => normalizeSearch(r.name).includes(q)) : all;
  }, [summary.data, query]);

  if (summary.isLoading) return <Skeleton />;
  if (!summary.data) return null;
  const { companies } = summary.data;

  const counted = (row: QmSummaryRow): number | null => countedValue(draft.counted[row.itemId]);
  const entered = (summary.data.rows ?? []).filter((r) => counted(r) !== null);
  const gaps = entered.filter((r) => gapOf(r, counted(r) ?? 0) !== 0);

  const setCounted = (itemId: string, text: string): void => setDraft((d) => ({ ...d, counted: { ...d.counted, [itemId]: text.replace(/[^\d]/g, '') } }));
  const setNote = (itemId: string, text: string): void => setDraft((d) => ({ ...d, notes: { ...d.notes, [itemId]: text } }));

  async function submit(): Promise<void> {
    const result = await save({
      lines: entered.map((r) => ({ itemId: r.itemId, counted: counted(r) ?? 0, ...(draft.notes[r.itemId]?.trim() ? { note: draft.notes[r.itemId]?.trim() } : {}) })),
      ...(draft.remarks.trim() ? { notes: draft.remarks.trim() } : {}),
    });
    if ('data' in result && result.data) {
      toast.success({ title: t.saved, detail: t.countedItems(result.data.lines.length) });
      setDraft(EMPTY_DRAFT);
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  const input = (row: QmSummaryRow) => (
    <input
      aria-label={`${t.counted}: ${row.name}`}
      inputMode="numeric"
      value={draft.counted[row.itemId] ?? ''}
      onChange={(e) => setCounted(row.itemId, e.target.value)}
      className="h-11 w-24 rounded-ctl border border-brass/50 bg-brass-wash text-center text-[16px] font-bold tabular-nums shadow-inset-field field-ring focus:outline-none sm:h-10 sm:w-20"
    />
  );
  const gapOfRow = (row: QmSummaryRow) => {
    const c = counted(row);
    return c === null ? <span className="text-rule-strong">·</span> : <GapChip gap={gapOf(row, c)} />;
  };
  const lastOf = (row: QmSummaryRow) =>
    row.last ? <span className="text-meta text-graphite tabular-nums">{t.lastValue(row.last.counted, shortDate(row.last.countedAt))}</span> : <span className="text-meta text-graphite">{t.neverCounted}</span>;

  return (
    <div className="space-y-5">
      <SearchField value={query} onSearch={setQuery} placeholder={t.searchPlaceholder} debounceMs={0} className="w-full sm:max-w-xs" />

      <Panel>
        {rows.length === 0 ? (
          <EmptyState>{query.trim() ? t.noMatch : t.empty}</EmptyState>
        ) : (
          <>
            {/* Phone: counting is data entry, so a card per item with the figures that matter and a big field. */}
            <ul className="divide-y divide-rule sm:hidden">
              {rows.map((row, i) => (
                <li key={row.itemId} className={`qm-row space-y-3 px-4 py-3 ${row.isActive ? '' : 'opacity-60'}`} style={{ '--i': i } as CSSProperties}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-body font-semibold">{row.name}</div>
                      <div className="mt-0.5 text-micro text-graphite tabular-nums">
                        {t.stock} {row.stockQty} · {t.held} {row.heldQty} · {t.shelf} {row.availableQty}
                      </div>
                      <div className="mt-0.5">{lastOf(row)}</div>
                    </div>
                    {input(row)}
                  </div>
                  {counted(row) !== null && (
                    <div className="flex items-center gap-3">
                      <GapChip gap={gapOf(row, counted(row) ?? 0)} />
                      <input
                        aria-label={`${t.note}: ${row.name}`}
                        value={draft.notes[row.itemId] ?? ''}
                        onChange={(e) => setNote(row.itemId, e.target.value)}
                        placeholder={t.notePlaceholder}
                        className="h-10 min-w-0 flex-1 rounded-ctl border border-rule-strong bg-card-raised px-3 text-[16px] shadow-inset-field field-ring focus:outline-none"
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>

            <div className="hidden sm:block">
              <div className="overflow-x-auto">
                <table className="row-hover w-full border-separate border-spacing-0">
                  <thead>
                    <tr>
                      <th className="th-glass sticky start-0 z-10 min-w-44 bg-card-raised px-3 py-2.5 text-start text-meta font-semibold text-ink-soft">{t.item}</th>
                      <th className="th-glass px-2 py-2.5 text-center text-meta font-semibold text-ink-soft">{t.stock}</th>
                      {companies.map((c) => (
                        <th key={c.code} className="th-glass px-2 py-2.5 text-center text-micro font-semibold leading-tight text-ink-soft">
                          {c.name}
                        </th>
                      ))}
                      <th className="th-glass px-2 py-2.5 text-center text-meta font-semibold text-ink-soft">{t.held}</th>
                      <th className="th-glass px-2 py-2.5 text-center text-meta font-semibold text-ink-soft">{t.shelf}</th>
                      <th className="th-glass px-2 py-2.5 text-center text-meta font-semibold text-ink-soft">{t.counted}</th>
                      <th className="th-glass px-2 py-2.5 text-center text-meta font-semibold text-ink-soft">{t.gap}</th>
                      <th className="th-glass min-w-40 px-2 py-2.5 text-start text-meta font-semibold text-ink-soft">{t.note}</th>
                      <th className="th-glass px-2 py-2.5 text-start text-meta font-semibold text-ink-soft">{t.last}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={row.itemId} className={`qm-row ${row.isActive ? '' : 'opacity-60'}`} style={{ '--i': i } as CSSProperties}>
                        <td className="sticky start-0 z-10 border-b border-rule bg-card-raised px-3 py-2 font-semibold">{row.name}</td>
                        <td className="border-b border-rule px-2 py-2 text-center font-bold tabular-nums">{row.stockQty}</td>
                        {companies.map((c) => (
                          <td key={c.code} className="border-b border-rule px-2 py-2 text-center tabular-nums text-ink-soft">
                            {row.byCompany[c.code] ?? <span className="text-rule-strong">·</span>}
                          </td>
                        ))}
                        <td className="border-b border-rule px-2 py-2 text-center font-semibold tabular-nums">{row.heldQty}</td>
                        <td className="border-b border-rule px-2 py-2 text-center font-semibold tabular-nums">{row.availableQty}</td>
                        <td className="border-b border-rule px-2 py-2 text-center">{input(row)}</td>
                        <td className="border-b border-rule px-2 py-2 text-center">{gapOfRow(row)}</td>
                        <td className="border-b border-rule px-2 py-2">
                          <input
                            aria-label={`${t.note}: ${row.name}`}
                            value={draft.notes[row.itemId] ?? ''}
                            onChange={(e) => setNote(row.itemId, e.target.value)}
                            placeholder={t.notePlaceholder}
                            disabled={counted(row) === null}
                            className="h-10 w-full rounded-ctl border border-rule-strong bg-card-raised px-3 text-body shadow-inset-field field-ring focus:outline-none disabled:opacity-40"
                          />
                        </td>
                        <td className="border-b border-rule px-2 py-2">{lastOf(row)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </Panel>

      <div className="sticky bottom-0 z-10 space-y-3 rounded-panel border border-rule bg-card-raised/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lift backdrop-blur">
        <TextField label={t.notes} value={draft.remarks} onChange={(v) => setDraft((d) => ({ ...d, remarks: v }))} inputClassName="h-10" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-meta font-semibold">{t.countedItems(entered.length)}</div>
            <div className="text-micro text-graphite">{entered.length > 0 ? (gaps.length === 0 ? t.ok : t.withGaps(gaps.length)) : t.draftKept}</div>
          </div>
          <div className="flex gap-2">
            <Button variant="quiet" onClick={() => setDraft(EMPTY_DRAFT)} disabled={entered.length === 0 && draft.remarks === ''}>
              {t.clear}
            </Button>
            <Button onClick={() => void submit()} disabled={entered.length === 0 || isLoading}>
              {isLoading ? t.saving : t.save}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function History() {
  const counts = useQmCountsQuery();
  const [open, setOpen] = useState<string | null>(null);
  const rows = counts.data?.rows ?? [];
  if (counts.isLoading) return <Skeleton />;
  return (
    <Panel>
      {rows.length === 0 ? (
        <EmptyState>{t.history.empty}</EmptyState>
      ) : (
        <ul className="divide-y divide-rule">
          {rows.map((c, i) => (
            <li key={c.id} className="qm-row flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ '--i': i } as CSSProperties}>
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold">{formatDateTime(c.countedAt)}</div>
                <div className="text-micro text-graphite">
                  {t.history.by(c.countedByName)} · {t.history.items(c.itemCount)}
                </div>
                {c.notes && <div className="text-meta text-ink-soft">{c.notes}</div>}
              </div>
              <div className="flex items-center gap-2">
                {c.gapCount === 0 ? <Tag tone="field">{t.history.none}</Tag> : <Tag tone={c.totalGap < 0 ? 'oxide' : 'brass'}>{t.withGaps(c.gapCount)}</Tag>}
                <Button size="sm" variant="quiet" onClick={() => setOpen(c.id)}>
                  {t.history.open}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && <CountDialog id={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function CountDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const count = useQmCountQuery(id);
  return (
    <Modal onClose={onClose} className="w-full max-w-lg">
      <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
        <h2 className="text-lead font-semibold">{count.data ? t.history.title(formatDateTime(count.data.countedAt)) : ''}</h2>
        {count.data && <p className="text-meta text-graphite">{t.history.by(count.data.countedByName)}</p>}
      </header>
      <div className="px-4 py-3">
        {count.isLoading || !count.data ? (
          <Spinner />
        ) : (
          <ul className="divide-y divide-rule">
            {count.data.lines.map((l) => (
              <li key={l.id} className="space-y-1 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold">{l.itemNameSnapshot}</span>
                  <GapChip gap={l.gap} />
                </div>
                <div className="text-micro text-graphite tabular-nums">
                  {t.counted} {l.counted} · {t.history.books}: {t.stock} {l.stockSnapshot}, {t.held} {l.heldSnapshot}
                </div>
                {l.note && <div className="text-meta text-ink-soft">{l.note}</div>}
              </li>
            ))}
          </ul>
        )}
        <div className="pt-3">
          <Button variant="quiet" onClick={onClose}>
            {he.common.close}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
