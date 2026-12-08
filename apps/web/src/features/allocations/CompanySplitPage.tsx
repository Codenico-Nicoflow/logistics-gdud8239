import { useMemo, useState } from 'react';
import { useCompanyMatrixQuery } from '../../lib/api';
import {
  CategoryDot,
  EmptyState,
  Figure,
  Panel,
  Select,
  Spinner,
  TableScroll,
  Td,
  TextField,
  Th,
} from '../../components/ui';
import { he } from '../../i18n/he';
import type { ItemCategory, MatrixRow } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';

/** What a company holds of one item. A zero is a dash, so the counts stand out. */
function Held({ value }: { value: number }) {
  return value === 0 ? (
    <span className="text-graphite">{he.companySplit.none}</span>
  ) : (
    <span className="text-lead font-bold">{value}</span>
  );
}

/**
 * `חלוקה לפלוגות` — read-only. What each company holds right now, from the open
 * signatures of its soldiers: no plan, no "what is left" (the allocation plan lives on תקופת שרות). Lists the same items
 * as מסכם (the catalog's `מופיע במסכם` flag), in the catalog's order, so an item
 * nobody holds yet still shows with a dash.
 */
export function CompanySplitPage() {
  const { all, nameOf } = useCompanies();
  const { data, isLoading } = useCompanyMatrixQuery();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<ItemCategory | ''>('');

  const rows = useMemo(() => (data ?? []).filter((r) => r.inSummary), [data]);

  // A column per active company, plus any deactivated one that still holds equipment, so nothing it
  // holds drops out of the totals.
  const codes = useMemo(
    () => all.filter((c) => c.isActive || rows.some((r) => (r.byCompany[c.code] ?? 0) > 0)).map((c) => c.code),
    [all, rows],
  );

  const categories = useMemo(() => [...new Set(rows.map((r) => r.category))], [rows]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter(
      (r: MatrixRow) =>
        (!category || r.category === category) &&
        (!needle || r.itemName.toLowerCase().includes(needle)),
    );
  }, [rows, q, category]);

  if (isLoading) return <Spinner />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{he.companySplit.title}</h1>
        <p className="mt-1 text-ink-soft">{he.companySplit.subtitle}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Figure label={he.companySplit.items} value={rows.length} />
      </div>

      <Panel>
        <div className="flex flex-wrap items-end gap-3 border-b border-rule px-4 py-3">
          <TextField
            label={he.companySplit.search}
            value={q}
            onChange={setQ}
            placeholder={he.companySplit.searchPlaceholder}
            className="w-64"
          />
          <Select
            label={he.companySplit.category}
            value={category}
            onChange={(v) => setCategory(v)}
            options={[
              { value: '', label: he.companySplit.allCategories },
              ...categories.map((c) => ({ value: c, label: he.categories[c] })),
            ]}
            className="w-44"
          />
        </div>

        {visible.length === 0 ? (
          <EmptyState>{he.common.noResults}</EmptyState>
        ) : (
          <>
            <div className="hidden sm:block">
              <TableScroll>
                <table className="row-hover w-full">
                  <thead>
                    <tr>
                      <Th>{he.companySplit.item}</Th>
                      {codes.map((c) => (
                        <Th key={c} numeric>
                          {nameOf(c)}
                        </Th>
                      ))}
                      <Th numeric>{he.companySplit.rowTotal}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row) => (
                      <tr key={row.itemId}>
                        <Td className="!py-1">
                          <span className="flex items-center gap-2 font-semibold">
                            <CategoryDot category={row.category} />
                            {row.itemName}
                          </span>
                        </Td>
                        {codes.map((c) => (
                          <Td key={c} numeric className="!py-1">
                            <Held value={row.byCompany[c] ?? 0} />
                          </Td>
                        ))}
                        <Td numeric className="!py-1">
                          <span className="font-bold text-field-dark">{row.total}</span>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>

            <ul className="divide-y divide-rule sm:hidden">
              {visible.map((row) => (
                <li key={row.itemId} className="space-y-1 px-4 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold">
                      <CategoryDot category={row.category} />
                      {row.itemName}
                    </span>
                    <span className="font-bold text-field-dark">{row.total}</span>
                  </div>
                  <div
                    className="grid gap-1 text-center"
                    style={{ gridTemplateColumns: `repeat(${Math.max(codes.length, 1)}, minmax(0, 1fr))` }}
                  >
                    {codes.map((c) => (
                      <div key={c}>
                        <div className="text-micro text-graphite">{nameOf(c)}</div>
                        <Held value={row.byCompany[c] ?? 0} />
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}
