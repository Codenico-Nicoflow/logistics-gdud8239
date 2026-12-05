import { useId, useMemo, useState } from 'react';
import { Pills } from '../../components/Pills';
import { Button } from '../../components/ui';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { Item } from '../../lib/types';

const f = he.signatures.filter;
export type ItemMatch = 'any' | 'all';

/**
 * "Who is signed for a נגב or a מאג": pick item types from a searchable list (in the catalog's order) and choose whether
 * a soldier must hold any of them or all of them. The same gesture as the אפסנאות grid's holder filter.
 */
export function HolderItemFilter({ items, selected, match, onChange }: { items: readonly Item[]; selected: readonly string[]; match: ItemMatch; onChange: (selected: string[], match: ItemMatch) => void }) {
  const listId = useId();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = useMemo(() => new Set(selected), [selected]);
  const nameOf = (id: string): string => items.find((i) => i.id === id)?.name ?? id;

  const options = useMemo(() => {
    const q = normalizeSearch(typed);
    return items.filter((i) => !chosen.has(i.id) && (!q || normalizeSearch(i.name).includes(q)));
  }, [items, typed, chosen]);

  const pick = (id: string): void => {
    onChange([...selected, id], match);
    setTyped('');
  };

  return (
    <div className="space-y-2 sm:col-span-2 lg:col-span-4">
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
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i.id)} className="flex min-h-11 w-full items-center px-3 text-start font-semibold hover:bg-card">
                    <span className="min-w-0 truncate">{i.name}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {selected.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full border border-field/40 bg-field-wash ps-3 text-meta font-semibold text-field-dark">
              {nameOf(id)}
              <button type="button" aria-label={f.remove(nameOf(id))} onClick={() => onChange(selected.filter((x) => x !== id), match)} className="flex h-9 w-9 items-center justify-center rounded-full text-graphite hover:text-oxide">
                <span aria-hidden="true">✕</span>
              </button>
            </span>
          ))}
          {selected.length > 1 && (
            <Pills
              label={f.matchLabel}
              value={match}
              options={[
                { value: 'any', label: f.matchAny },
                { value: 'all', label: f.matchAll },
              ]}
              onChange={(m) => onChange([...selected], m)}
            />
          )}
          <Button variant="quiet" size="sm" onClick={() => onChange([], 'any')}>
            {f.clear}
          </Button>
        </div>
      )}
    </div>
  );
}
