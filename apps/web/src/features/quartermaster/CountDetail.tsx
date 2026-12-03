import { useMemo, useState } from 'react';
import { Button, formatDateTime, Modal, Spinner } from '../../components/ui';
import { he } from '../../i18n/he';
import { useQmCountQuery } from '../../lib/api';
import type { QmCountLine } from '../../lib/types';

const t = he.quartermaster.summary;
const d = t.history.detail;

type Kind = 'missing' | 'surplus' | 'ok';
const kindOf = (l: QmCountLine): Kind => (l.gap < 0 ? 'missing' : l.gap > 0 ? 'surplus' : 'ok');

const TONE: Record<Kind, { chip: string; bar: string }> = {
  missing: { chip: 'bg-oxide text-white', bar: 'bg-oxide' },
  surplus: { chip: 'bg-brass text-white', bar: 'bg-brass' },
  ok: { chip: 'bg-field-wash text-field-dark', bar: 'bg-field' },
};

/** The verdict of a line in words, on a solid chip that reads at a glance: "חסר 2", "עודף 1", "תקין". */
function Verdict({ gap }: { gap: number }) {
  const kind: Kind = gap < 0 ? 'missing' : gap > 0 ? 'surplus' : 'ok';
  const text = gap < 0 ? t.missing(-gap) : gap > 0 ? t.surplus(gap) : t.ok;
  return <span className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-meta font-bold ${TONE[kind].chip}`}>{text}</span>;
}

/** One number with its name above it, in ink and at a readable size: the grey micro line it replaces was the problem. */
function Figure({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-meta text-ink-soft">{label}</div>
      <div className="text-body font-bold tabular-nums text-ink">{value}</div>
      {hint && <div className="text-micro text-ink-soft">{hint}</div>}
    </div>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: 'oxide' | 'brass' | 'field' | 'ink' }) {
  const color = { oxide: 'text-oxide', brass: 'text-brass', field: 'text-field-dark', ink: 'text-ink' }[tone];
  return (
    <div className="rounded-ctl border border-rule bg-card-raised px-3 py-2 text-center">
      <div className={`text-title font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-meta text-ink-soft">{label}</div>
    </div>
  );
}

/**
 * One saved count, read top to bottom: who and when, the shape of it in four numbers, the remark on the count itself,
 * then the lines that need attention first (missing, then surplus) and the ones that matched below. Each line says what
 * was found on the shelf against what the books expected there, instead of three bare figures.
 */
export function CountDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const count = useQmCountQuery(id);
  const [onlyGaps, setOnlyGaps] = useState(false);

  const lines = useMemo(() => {
    const order: Record<Kind, number> = { missing: 0, surplus: 1, ok: 2 };
    return [...(count.data?.lines ?? [])].sort((a, b) => order[kindOf(a)] - order[kindOf(b)] || a.itemNameSnapshot.localeCompare(b.itemNameSnapshot, 'he'));
  }, [count.data]);
  const missing = lines.filter((l) => l.gap < 0).length;
  const surplus = lines.filter((l) => l.gap > 0).length;
  const ok = lines.length - missing - surplus;
  const shown = onlyGaps ? lines.filter((l) => l.gap !== 0) : lines;

  return (
    <Modal onClose={onClose} className="w-full max-w-2xl">
      <header className="sticky top-0 z-10 rounded-t-panel border-b border-rule bg-card px-5 py-4">
        <h2 className="text-title font-bold text-ink">{count.data ? t.history.title(formatDateTime(count.data.countedAt)) : ''}</h2>
        {count.data && <p className="mt-0.5 text-body text-ink-soft">{t.history.by(count.data.countedByName)}</p>}
      </header>

      <div className="space-y-4 px-5 py-4">
        {count.isLoading || !count.data ? (
          <Spinner />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat value={lines.length} label={d.counted} tone="ink" />
              <Stat value={ok} label={d.okCount} tone="field" />
              <Stat value={missing} label={d.missingCount} tone="oxide" />
              <Stat value={surplus} label={d.surplusCount} tone="brass" />
            </div>

            {count.data.notes && (
              <div className="rounded-ctl border border-brass/40 bg-brass-wash px-4 py-3">
                <div className="text-meta font-bold text-brass">{d.countNotes}</div>
                <p className="mt-1 whitespace-pre-line text-body text-ink">{count.data.notes}</p>
              </div>
            )}

            {missing + surplus > 0 && (
              <div role="radiogroup" aria-label={d.show} className="flex flex-wrap items-center gap-2">
                {[
                  { v: false, label: d.all(lines.length) },
                  { v: true, label: d.onlyGaps(missing + surplus) },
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
              {shown.map((l) => {
                const kind = kindOf(l);
                const expected = l.stockSnapshot - l.heldSnapshot;
                return (
                  <li key={l.id} className="relative overflow-hidden rounded-ctl border border-rule bg-card-raised py-3 pe-4 ps-5">
                    <span aria-hidden="true" className={`absolute inset-y-0 start-0 w-1.5 ${TONE[kind].bar}`} />
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-body font-bold text-ink">{l.itemNameSnapshot}</span>
                      <Verdict gap={l.gap} />
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-3">
                      <Figure label={d.found} value={l.counted} />
                      <Figure label={d.expected} value={expected} hint={d.expectedHow(l.stockSnapshot, l.heldSnapshot)} />
                      <Figure label={d.heldLabel} value={l.heldSnapshot} />
                    </div>
                    {l.note && (
                      <div className="mt-2.5 rounded-ctl bg-brass-wash px-3 py-2">
                        <span className="text-meta font-bold text-brass">{d.note}: </span>
                        <span className="whitespace-pre-line text-body text-ink">{l.note}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <footer className="sticky bottom-0 rounded-b-panel border-t border-rule bg-card px-5 py-3">
        <Button variant="quiet" onClick={onClose}>
          {he.common.close}
        </Button>
      </footer>
    </Modal>
  );
}
