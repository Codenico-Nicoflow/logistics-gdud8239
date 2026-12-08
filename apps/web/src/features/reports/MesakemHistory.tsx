import { useMemo, useState, type CSSProperties } from 'react';
import { Button, CategoryDot, EmptyState, formatDateTime, Modal, Panel, Skeleton, Spinner, Tag } from '../../components/ui';
import { he } from '../../i18n/he';
import { useMesakemHistoryQuery, useMesakemSnapshotQuery } from '../../lib/api';
import type { MesakemRow } from '../../lib/types';

const t = he.summary.history;

const dayLabel = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('he-IL', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

type Kind = 'missing' | 'surplus' | 'ok' | 'empty';
const kindOf = (r: MesakemRow): Kind => (r.gap === null ? 'empty' : r.gap > 0 ? 'missing' : r.gap < 0 ? 'surplus' : 'ok');

const TONE: Record<Kind, { chip: string; bar: string }> = {
  missing: { chip: 'bg-oxide text-white', bar: 'bg-oxide' },
  surplus: { chip: 'bg-brass text-white', bar: 'bg-brass' },
  ok: { chip: 'bg-field-wash text-field-dark', bar: 'bg-field' },
  empty: { chip: 'bg-card text-ink-soft', bar: 'bg-rule-strong' },
};

function Figure({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="min-w-0">
      <div className="text-meta text-ink-soft">{label}</div>
      <div className="text-body font-bold tabular-nums text-ink">{value ?? '—'}</div>
    </div>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: 'oxide' | 'field' | 'ink' | 'sky' }) {
  const color = { oxide: 'text-oxide', field: 'text-field-dark', ink: 'text-ink', sky: 'text-ink' }[tone];
  return (
    <div className="rounded-ctl border border-rule bg-card-raised px-3 py-2 text-center">
      <div className={`text-title font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-meta text-ink-soft">{label}</div>
    </div>
  );
}

/** One finished day, read like the PDF that went to Slack: the shape of it in four numbers, then what was off first. */
function SnapshotDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const snap = useMesakemSnapshotQuery(id);
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);

  const rows = useMemo(() => {
    const order: Record<Kind, number> = { missing: 0, surplus: 1, empty: 2, ok: 3 };
    return [...(snap.data?.rows ?? [])].sort((a, b) => order[kindOf(a)] - order[kindOf(b)]);
  }, [snap.data]);
  const gaps = rows.filter((r) => r.gap !== null && r.gap !== 0).length;
  const filled = rows.filter((r) => r.nashkiyaQty !== null).length;
  const shown = onlyGaps ? rows.filter((r) => r.gap !== null && r.gap !== 0) : rows;

  return (
    <Modal onClose={onClose} className="w-full max-w-2xl">
      <header className="sticky top-0 z-10 rounded-t-panel border-b border-rule bg-card px-5 py-4">
        <h2 className="text-title font-bold text-ink">{snap.data ? t.title(dayLabel(snap.data.date)) : ''}</h2>
        {snap.data && (
          <p className="mt-0.5 text-body text-ink-soft">
            {t.by(snap.data.takenByName)} · {formatDateTime(snap.data.takenAt)}
          </p>
        )}
      </header>

      <div className="space-y-4 px-5 py-4">
        {snap.isLoading || !snap.data ? (
          <Spinner />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat value={rows.length} label={he.summary.item} tone="ink" />
              <Stat value={filled} label={t.filled} tone="sky" />
              <Stat value={filled - gaps} label={t.ok} tone="field" />
              <Stat value={gaps} label={he.summary.gap} tone={gaps ? 'oxide' : 'field'} />
            </div>

            {gaps > 0 && (
              <div role="radiogroup" aria-label={t.show} className="flex flex-wrap items-center gap-2">
                {[
                  { v: false, label: t.all(rows.length) },
                  { v: true, label: t.onlyGaps(gaps) },
                ].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    role="radio"
                    aria-checked={onlyGaps === o.v}
                    onClick={() => setOnlyGaps(o.v)}
                    className={`min-h-10 rounded-full border px-4 text-meta font-semibold transition-colors ${onlyGaps === o.v ? 'border-field bg-field text-white' : 'border-rule-strong bg-card-raised text-ink-soft hover:bg-card'}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}

            <ul className="space-y-2.5">
              {shown.map((r) => {
                const kind = kindOf(r);
                const verdict =
                  r.gap === null ? t.notFilled : r.gap === 0 ? t.okChip : r.gap > 0 ? t.missing(r.gap) : t.surplus(-r.gap);
                return (
                  <li key={r.itemId} className="relative overflow-hidden rounded-ctl border border-rule bg-card-raised py-3 pe-4 ps-5">
                    <span aria-hidden="true" className={`absolute inset-y-0 start-0 w-1.5 ${TONE[kind].bar}`} />
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-body font-bold text-ink">
                        <CategoryDot category={r.category} />
                        {r.itemName}
                      </span>
                      <span className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-meta font-bold ${TONE[kind].chip}`}>
                        {verdict}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-3">
                      <Figure label={he.summary.authorized} value={r.onHandQty} />
                      <Figure label={he.summary.issued} value={r.issued} />
                      <Figure label={he.summary.inArmory} value={r.nashkiyaQty} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {pdfOpen && (
        // In-app rather than a new tab: a phone has no back button there, and this one always has.
        <div className="fixed inset-0 z-[70] flex flex-col bg-card">
          <div className="flex items-center gap-2 border-b border-rule px-3 py-2">
            <Button variant="quiet" size="sm" onClick={() => setPdfOpen(false)}>
              <span aria-hidden="true">→</span>
              {he.common.back}
            </Button>
            <a
              href={`/api/mesakem/history/${id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="ms-auto inline-flex min-h-10 items-center text-meta font-semibold text-field hover:underline"
            >
              {t.openPdfTab}
            </a>
          </div>
          <iframe title={t.downloadPdf} src={`/api/mesakem/history/${id}/pdf`} className="w-full flex-1" />
        </div>
      )}

      <footer className="sticky bottom-0 flex flex-wrap gap-2 rounded-b-panel border-t border-rule bg-card px-5 py-3">
        <Button onClick={() => setPdfOpen(true)}>{t.downloadPdf}</Button>
        <Button variant="quiet" onClick={onClose}>
          {he.common.close}
        </Button>
      </footer>
    </Modal>
  );
}

/** Every finished day, newest first. */
export function MesakemHistory() {
  const history = useMesakemHistoryQuery();
  const [open, setOpen] = useState<string | null>(null);
  const rows = history.data ?? [];
  if (history.isLoading) return <Skeleton />;
  return (
    <Panel>
      {rows.length === 0 ? (
        <EmptyState>{t.empty}</EmptyState>
      ) : (
        <ul className="divide-y divide-rule">
          {rows.map((e, i) => (
            <li key={e.id} className="qm-row flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ '--i': i } as CSSProperties}>
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold">{dayLabel(e.date)}</div>
                <div className="text-meta text-ink-soft">
                  {t.by(e.takenByName)} · {formatDateTime(e.takenAt)} · {t.items(e.itemCount)}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {e.isCorrection && <Tag tone="brass">{t.correction}</Tag>}
                  {!e.sentToSlack && <Tag>{t.noSlack}</Tag>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {e.gapCount === 0 ? <Tag tone="field">{t.allOk}</Tag> : <Tag tone="oxide">{he.summary.withGaps(e.gapCount)}</Tag>}
                <Button size="sm" variant="quiet" onClick={() => setOpen(e.id)}>
                  {t.open}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && <SnapshotDetail id={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
