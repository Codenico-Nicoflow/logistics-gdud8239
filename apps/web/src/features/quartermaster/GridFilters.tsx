import { useId, useMemo, useState } from 'react';
import { SearchField, Tag } from '../../components/ui';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { QmGrid, QmGridRow } from '../../lib/types';
import { holderCounts, isFiltered, NO_FILTER, type GridFilter, type HoldStatus, type MatchMode } from './gridFilter';

const t = he.quartermaster.grid;
const f = t.filter;

/** One of a few exclusive choices as a row of pills; a radiogroup so a screen reader hears it as one question. */
function Pills<V extends string>({ label, value, options, onChange, disabled }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <span className="text-meta font-semibold text-graphite">{label}</span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-full border px-3 text-meta font-semibold transition-[background-color,color,border-color,transform] duration-150 active:scale-95 motion-reduce:transition-none ${
            o.value === value ? 'border-field bg-field text-white' : 'border-rule-strong bg-card-raised text-ink-soft hover:bg-card'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Find soldiers by what they physically hold. A name search answers "where is X"; this answers "who has this".
 * Pick one or more items from a searchable list that says how many hold each, choose whether any or all must be
 * held, or just filter on holding anything / nothing. Everything is applied to the company on screen.
 */
export function GridFilters({ grid, filter, onChange, shown }: { grid: QmGrid; filter: GridFilter; onChange: (next: GridFilter) => void; shown: number }) {
  const listId = useId();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const everyItem = useMemo(() => [...grid.items, ...(grid.otherItems ?? [])], [grid.items, grid.otherItems]);
  const columns = useMemo(() => new Set(grid.items.map((i) => i.id)), [grid.items]);
  const counts = useMemo(() => holderCounts(grid.soldiers as readonly QmGridRow[], everyItem.map((i) => i.id)), [grid.soldiers, everyItem]);
  const chosen = new Set(filter.itemIds);

  const options = useMemo(() => {
    const q = normalizeSearch(typed);
    return everyItem
      .filter((i) => !chosen.has(i.id) && (!q || normalizeSearch(i.name).includes(q)))
      .filter((i) => (counts.get(i.id) ?? 0) > 0 || q !== '')
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'he'));
    // `chosen` is derived from filter.itemIds, listed through it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyItem, typed, counts, filter.itemIds]);

  const pick = (id: string): void => {
    onChange({ ...filter, itemIds: [...filter.itemIds, id], status: 'all' });
    setTyped('');
  };
  const nameOf = (id: string): string => everyItem.find((i) => i.id === id)?.name ?? id;
  const matchOptions: { value: MatchMode; label: string }[] = [
    { value: 'any', label: f.matchAny },
    { value: 'all', label: f.matchAll },
  ];
  const statusOptions: { value: HoldStatus; label: string }[] = [
    { value: 'all', label: f.statusAll },
    { value: 'holding', label: f.statusHolding },
    { value: 'none', label: f.statusNone },
  ];

  return (
    <div className="space-y-3 rounded-panel border border-rule bg-card-raised px-4 py-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <SearchField value={filter.query} onSearch={(query) => onChange({ ...filter, query })} placeholder={t.searchPlaceholder} debounceMs={0} className="w-full" />
        <div className="relative">
          <input
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label={f.itemLabel}
            value={typed}
            placeholder={f.itemPlaceholder}
            onChange={(e) => {
              setTyped(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'Enter' && options[0]) {
                e.preventDefault();
                pick(options[0].id);
              }
            }}
            className="h-10 w-full rounded-ctl border border-rule-strong bg-card-raised px-3 text-[16px] shadow-inset-field field-ring focus:outline-none"
          />
          {open && (
            <ul id={listId} role="listbox" aria-label={f.itemLabel} className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-ctl border border-rule bg-card-raised py-1 shadow-lift">
              {options.length === 0 ? (
                <li className="px-3 py-2 text-meta text-graphite">{f.noItemMatch}</li>
              ) : (
                options.map((i) => (
                  <li key={i.id} role="option" aria-selected={false}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i.id)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-start hover:bg-card">
                      <span className="min-w-0 truncate font-semibold">{i.name}</span>
                      <span className="shrink-0 text-meta text-graphite tabular-nums">{f.optionHolders(counts.get(i.id) ?? 0)}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      </div>

      {filter.itemIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {filter.itemIds.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full border border-field/40 bg-field-wash ps-3 text-meta font-semibold text-field-dark">
              {nameOf(id)}
              {!columns.has(id) && <span className="text-micro font-normal text-graphite">· {f.extraColumn}</span>}
              <button
                type="button"
                aria-label={f.remove(nameOf(id))}
                onClick={() => onChange({ ...filter, itemIds: filter.itemIds.filter((x) => x !== id) })}
                className="flex h-9 w-9 items-center justify-center rounded-full text-graphite hover:text-oxide"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </span>
          ))}
          {filter.itemIds.length > 1 && <Pills label={f.matchLabel} value={filter.match} options={matchOptions} onChange={(match) => onChange({ ...filter, match })} />}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pills label={f.statusLabel} value={filter.status} options={statusOptions} disabled={filter.itemIds.length > 0} onChange={(status) => onChange({ ...filter, status })} />
        <div className="flex items-center gap-3">
          <Tag tone={isFiltered(filter) ? 'field' : 'neutral'}>{f.summary(shown, grid.soldiers.length)}</Tag>
          {isFiltered(filter) && (
            <button type="button" onClick={() => onChange(NO_FILTER)} className="inline-flex min-h-10 items-center text-meta font-semibold text-field hover:underline">
              {f.reset}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
