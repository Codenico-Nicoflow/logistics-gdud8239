import { useMemo, useState, type CSSProperties } from 'react';
import { EmptyState, Panel, SearchField, Tag, TextField } from '../../components/ui';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { QmHolding, QmItem } from '../../lib/types';
import { ceilingQuantity, changesOf, maxQuantity, overBooks, type QmBasketLine } from './qmBasket';

const t = he.quartermaster;

/** A round, thumb-sized button: the quantity is changed far more often than anything else on this screen. */
function Step({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rule-strong bg-card-raised text-title font-semibold text-ink shadow-inset-field transition-[transform,background-color,opacity] duration-150 hover:bg-card active:scale-90 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 motion-reduce:transition-none"
    >
      {children}
    </button>
  );
}

/** What this line does to what he holds, as a chip the eye can pick out down a list. */
function ChangeChip({ before, after }: { before: number; after: number }) {
  if (before === after) return null;
  const text = before === 0 ? t.issue.change.added : after > before ? t.issue.change.more(after - before) : t.issue.change.less(before - after);
  return (
    <span key={`${before}-${after}`} className="stock-pop">
      <Tag tone={after > before ? 'field' : 'brass'}>{text}</Tag>
    </span>
  );
}

/**
 * The list the soldier will sign for. It starts as exactly what he holds, so changing his equipment is editing
 * a list rather than issuing and returning in separate steps. A phone gets one column of large controls; nothing
 * here scrolls sideways.
 */
export function QmBasketEditor({
  holdings,
  items,
  lines,
  onChange,
}: {
  holdings: readonly QmHolding[];
  items: readonly QmItem[];
  lines: readonly QmBasketLine[];
  onChange: (lines: QmBasketLine[]) => void;
}) {
  const [query, setQuery] = useState('');
  const held = useMemo(() => new Map(holdings.map((h) => [h.itemId, h.quantity])), [holdings]);
  const inList = useMemo(() => new Set(lines.map((l) => l.item.id)), [lines]);

  const addable = useMemo(() => {
    const q = normalizeSearch(query);
    return items.filter((i) => i.isActive && (!q || normalizeSearch(i.name).includes(q)));
  }, [items, query]);

  const setLine = (id: string, patch: Partial<QmBasketLine>): void =>
    onChange(lines.map((l) => (l.item.id === id ? { ...l, ...patch } : l)));

  const setQuantity = (line: QmBasketLine, value: number): void => {
    const ceiling = ceilingQuantity(line, held);
    setLine(line.item.id, { quantity: Math.min(Math.max(value, 1), Math.max(ceiling, 1)) });
  };

  return (
    <div className="space-y-5">
      <Panel title={t.issue.listTitle}>
        <div className="space-y-1 px-4 py-4">
          <p className="text-meta text-graphite">{t.issue.listHint}</p>
          {lines.length === 0 ? (
            <p className={`py-6 text-center ${holdings.length > 0 ? 'font-semibold text-oxide' : 'text-graphite'}`}>
              {holdings.length > 0 ? t.issue.emptyListReturn : t.issue.emptyList}
            </p>
          ) : (
            <ul className="divide-y divide-rule">
              {lines.map((line, i) => {
                const max = maxQuantity(line, held);
                const over = overBooks(line, held);
                const before = held.get(line.item.id) ?? 0;
                return (
                  <li key={line.item.id} className="qm-row space-y-2 py-3" style={{ '--i': i } as CSSProperties}>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-body font-semibold">{line.item.name}</span>
                          <ChangeChip before={before} after={line.quantity} />
                          {over > 0 && <Tag tone="brass">{t.issue.overBooks(over)}</Tag>}
                        </div>
                        <div className="text-micro text-graphite">
                          {line.item.unitOfMeasure} · {t.issue.maxHint(max)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Step label={t.issue.fewer(line.item.name)} disabled={line.quantity <= 1} onClick={() => setQuantity(line, line.quantity - 1)}>
                          −
                        </Step>
                        <input
                          aria-label={t.issue.quantityOf(line.item.name)}
                          inputMode="numeric"
                          value={line.quantity}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(/\D/g, ''));
                            if (Number.isInteger(n) && n > 0) setQuantity(line, n);
                          }}
                          className="h-11 w-14 rounded-ctl border border-rule-strong bg-card-raised text-center text-[16px] font-semibold tabular-nums shadow-inset-field field-ring focus:outline-none"
                        />
                        <Step label={t.issue.more(line.item.name)} disabled={line.quantity >= ceilingQuantity(line, held)} onClick={() => setQuantity(line, line.quantity + 1)}>
                          +
                        </Step>
                        <button
                          type="button"
                          aria-label={t.issue.remove(line.item.name)}
                          onClick={() => onChange(lines.filter((l) => l.item.id !== line.item.id))}
                          className="ms-1 flex h-11 w-11 items-center justify-center rounded-full text-graphite transition-colors hover:bg-oxide-wash hover:text-oxide"
                        >
                          <span aria-hidden="true">✕</span>
                        </button>
                      </div>
                    </div>
                    <TextField
                      label={t.issue.note}
                      required
                      value={line.lineNotes}
                      onChange={(v) => setLine(line.item.id, { lineNotes: v })}
                      placeholder={t.issue.notePlaceholder}
                      inputClassName="h-10"
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Panel>

      <Panel title={t.issue.addTitle}>
        <div className="space-y-3 px-4 py-4">
          <SearchField value={query} onSearch={setQuery} placeholder={t.issue.addSearch} debounceMs={0} />
          {addable.length === 0 ? (
            <EmptyState>{t.issue.addNone}</EmptyState>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {addable.map((item) => {
                const already = inList.has(item.id);
                const soldOut = item.availableQty <= 0;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => onChange([...lines, { item, quantity: 1, lineNotes: '' }])}
                      className="flex min-h-12 w-full items-center justify-between gap-2 rounded-ctl border border-rule bg-card-raised px-3 py-2 text-start transition-[transform,background-color,opacity] duration-150 hover:bg-card active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none"
                    >
                      <span className="min-w-0 truncate font-semibold">{item.name}</span>
                      {already ? (
                        <Tag>{t.issue.inList}</Tag>
                      ) : soldOut ? (
                        <Tag tone="brass">{t.issue.soldOut}</Tag>
                      ) : (
                        <span className="shrink-0 text-meta text-graphite tabular-nums">
                          {t.available} {item.availableQty}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}

/** The one-line account of what the list does, for the bar that sits above the buttons. */
export function ChangeSummary({ holdings, lines }: { holdings: readonly QmHolding[]; lines: readonly QmBasketLine[] }) {
  const changes = changesOf(holdings, lines);
  return changes.length === 0 ? (
    <span className="text-meta text-graphite">{t.issue.noChange}</span>
  ) : (
    <span className="text-meta font-semibold text-field-dark">{t.issue.summary(changes.length)}</span>
  );
}
