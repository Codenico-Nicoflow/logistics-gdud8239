import { useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useQmGridQuery } from '../../lib/api';
import { EmptyState, Panel, SearchField, Skeleton, Tag } from '../../components/ui';
import { he } from '../../i18n/he';
import { addressOf } from '../../app/navConfig';
import { normalizeSearch } from '../../lib/search';
import type { QmGrid, QmGridRow } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';
import type { IssueLocationState } from './QuartermasterIssuePage';

const t = he.quartermaster.grid;

const fullName = (s: Pick<QmGridRow, 'firstName' | 'lastName'>): string => `${s.firstName} ${s.lastName}`;

const issueStateOf = (soldier: QmGridRow): IssueLocationState => ({
  qmSoldier: { id: soldier.id, firstName: soldier.firstName, lastName: soldier.lastName },
});

/** The button every soldier row and card has: to the issue screen with him already chosen. A real button, not a text link. */
function UpdateLink({ soldier, wide }: { soldier: QmGridRow; wide?: boolean }) {
  return (
    <Link
      to={addressOf('qmIssue')}
      state={issueStateOf(soldier)}
      title={t.updateTitle(fullName(soldier))}
      className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-ctl bg-field px-3.5 text-meta font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-field-bright active:scale-95 motion-reduce:transition-none ${wide ? 'w-full' : ''}`}
    >
      <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
        <path d="M4 13.5V16h2.5l7.4-7.4-2.5-2.5L4 13.5ZM15.2 6.9a.9.9 0 0 0 0-1.3l-1.8-1.8a.9.9 0 0 0-1.3 0l-1.2 1.2 3.1 3.1 1.2-1.2Z" fill="currentColor" />
      </svg>
      {t.update}
    </Link>
  );
}

/** His name, which is also a way in: the same place the button goes. */
function SoldierName({ soldier }: { soldier: QmGridRow }) {
  return (
    <Link to={addressOf('qmIssue')} state={issueStateOf(soldier)} className="font-semibold hover:text-field-dark hover:underline">
      {fullName(soldier)}
    </Link>
  );
}

function SoldierTags({ soldier }: { soldier: QmGridRow }) {
  return (
    <>
      {soldier.isRasap && <Tag tone="field">{t.rasap}</Tag>}
      {!soldier.isActive && <Tag tone="brass">{t.inactive}</Tag>}
    </>
  );
}

/**
 * The spreadsheet's company tab, read from the signed forms: a row per soldier, a column per item marked for the grid.
 * Read-only on purpose, since a quantity that is typed into a cell would have no form behind it. A desk gets the table;
 * a phone gets a card per soldier listing what he holds, drawn from the same data.
 */
export function QuartermasterGridPage() {
  const { active, isLoading: companiesLoading } = useCompanies();
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const company = picked ?? active[0]?.code ?? '';
  const grid = useQmGridQuery(company, { skip: company === '' });

  const rows = useMemo(() => {
    const all = grid.data?.soldiers ?? [];
    const q = normalizeSearch(query);
    return q ? all.filter((s) => normalizeSearch(`${fullName(s)} ${s.personalNumber ?? ''}`).includes(q)) : all;
  }, [grid.data, query]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>

      <div role="tablist" aria-label={t.pickCompany} className="flex flex-wrap gap-2">
        {active.map((c) => (
          <button
            key={c.code}
            type="button"
            role="tab"
            aria-selected={c.code === company}
            onClick={() => setPicked(c.code)}
            className={`min-h-11 rounded-full border px-4 text-body font-semibold transition-[background-color,color,border-color,transform] duration-200 active:scale-95 motion-reduce:transition-none ${
              c.code === company ? 'border-field bg-field text-white shadow-lift' : 'border-rule-strong bg-card-raised text-ink-soft hover:bg-card'
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>

      <p className="rounded-ctl border border-field/25 bg-field-wash px-3 py-2 text-meta text-field-dark">{t.howTo}</p>

      <SearchField value={query} onSearch={setQuery} placeholder={t.searchPlaceholder} debounceMs={0} className="w-full sm:max-w-xs" />

      {companiesLoading || grid.isLoading ? (
        <Skeleton />
      ) : !grid.data ? null : (
        <GridView grid={grid.data} rows={rows} filtered={query.trim() !== ''} />
      )}
    </div>
  );
}

function GridView({ grid, rows, filtered }: { grid: QmGrid; rows: QmGridRow[]; filtered: boolean }) {
  if (grid.soldiers.length === 0) {
    return (
      <Panel>
        <EmptyState>{t.none}</EmptyState>
      </Panel>
    );
  }
  if (rows.length === 0) {
    return (
      <Panel>
        <EmptyState>{filtered ? t.noMatch : t.none}</EmptyState>
      </Panel>
    );
  }
  const nameOfItem = new Map(grid.items.map((i) => [i.id, i]));

  return (
    <Panel title={t.soldiers(rows.length)}>
      {/* Phone: what he holds, as chips, under his name. */}
      <ul className="divide-y divide-rule sm:hidden">
        {rows.map((s, i) => {
          const held = Object.entries(s.cells);
          return (
            <li key={s.id} className="qm-row space-y-2 px-4 py-3" style={{ '--i': i } as CSSProperties}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-body">
                    <SoldierName soldier={s} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <SoldierTags soldier={s} />
                  </div>
                </div>
              </div>
              {held.length === 0 && s.hiddenKinds === 0 ? (
                <div className="text-meta text-graphite">{t.holdsNothing}</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {held.map(([itemId, qty]) => (
                    <span key={itemId} className="inline-flex items-center gap-1 rounded-ctl border border-field/30 bg-field-wash px-2 py-1 text-meta font-semibold text-field-dark">
                      {nameOfItem.get(itemId)?.name}
                      <span className="tabular-nums">×{qty}</span>
                    </span>
                  ))}
                  {s.hiddenKinds > 0 && (
                    <span title={t.moreKindsHint} className="inline-flex items-center rounded-ctl border border-rule bg-card px-2 py-1 text-meta text-ink-soft">
                      {t.moreKinds(s.hiddenKinds)}
                    </span>
                  )}
                </div>
              )}
              <UpdateLink soldier={s} wide />
            </li>
          );
        })}
      </ul>

      {/* Desk: the table itself. A read-only report, so it may scroll sideways when there are many columns. */}
      <div className="hidden sm:block">
        {grid.items.length === 0 ? (
          <EmptyState>{t.noItems}</EmptyState>
        ) : (
          <div className="scroll-slim table-sticky">
            <table className="row-hover w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className="th-glass sticky start-0 z-10 min-w-48 bg-card-raised px-3 py-2.5 text-start text-meta font-semibold text-ink-soft">{t.soldier}</th>
                  {grid.items.map((i) => (
                    <th key={i.id} className="th-glass min-w-20 px-2 py-2.5 text-center text-micro font-semibold leading-tight text-ink-soft">
                      {i.name}
                    </th>
                  ))}
                  <th className="th-glass px-2 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => (
                  <tr key={s.id} className="qm-row" style={{ '--i': i } as CSSProperties}>
                    <td className="sticky start-0 z-10 border-b border-rule bg-card-raised px-3 py-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <SoldierName soldier={s} />
                        <SoldierTags soldier={s} />
                        {s.hiddenKinds > 0 && (
                          <span title={t.moreKindsHint} className="text-micro text-graphite">
                            {t.moreKinds(s.hiddenKinds)}
                          </span>
                        )}
                      </div>
                      {s.personalNumber && <div className="text-micro text-graphite tabular-nums">{s.personalNumber}</div>}
                    </td>
                    {grid.items.map((item) => {
                      const qty = s.cells[item.id];
                      return (
                        <td key={item.id} className="border-b border-rule px-2 py-2 text-center">
                          {qty ? <span className="inline-block min-w-7 rounded-ctl bg-field-wash px-1.5 py-0.5 font-bold tabular-nums text-field-dark">{qty}</span> : <span className="text-rule-strong">·</span>}
                        </td>
                      );
                    })}
                    <td className="border-b border-rule px-2 py-2 text-end">
                      <UpdateLink soldier={s} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="sticky start-0 z-10 bg-card-raised px-3 py-2.5 text-meta font-bold text-ink-soft">{t.total}</td>
                  {grid.items.map((i) => (
                    <td key={i.id} className="px-2 py-2.5 text-center font-bold tabular-nums">
                      {grid.totals[i.id] ?? 0}
                    </td>
                  ))}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </Panel>
  );
}
