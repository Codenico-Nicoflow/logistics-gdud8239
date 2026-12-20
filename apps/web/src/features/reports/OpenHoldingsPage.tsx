import { useMemo, useState } from 'react';
import { useOpenHoldingsQuery } from '../../lib/api';
import { Button, EmptyState, ErrorState, formatDateTime, Panel, SearchField, Select, Skeleton, Tag, TableScroll, Td, Th } from '../../components/ui';
import { he } from '../../i18n/he';
import type { OpenHoldingLine, OpenHoldingSoldier, OpenHoldingsWorld } from '../../lib/types';
import { filterSoldiers } from './openHoldingsFilter';

const t = he.openHoldings;

function Kpi({ label, value, tone }: { label: string; value: number; tone: 'oxide' | 'brass' | 'field' }) {
  const color = { oxide: 'text-oxide', brass: 'text-brass', field: 'text-field-dark' }[tone];
  return (
    <div className="rounded-panel border border-rule bg-card-raised px-3 py-3 text-center">
      <div className={`text-display font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-meta text-graphite">{label}</div>
    </div>
  );
}

function LineRow({ line }: { line: OpenHoldingLine }) {
  return (
    <li className="flex items-center gap-2 border-t border-rule/60 px-4 py-2 text-body first:border-t-0">
      <span className="min-w-0 flex-1">{line.item}</span>
      {line.serial ? <span className="serial">{line.serial}</span> : line.outstanding > 0 && <span className="font-semibold tabular-nums">{t.pieces(line.outstanding)}</span>}
      {line.stored > 0 && <Tag tone="brass">{line.serial ? t.storedTag : `${t.storedTag} ${line.stored}`}</Tag>}
    </li>
  );
}

function SoldierCard({ soldier }: { soldier: OpenHoldingSoldier }) {
  return (
    <li className="overflow-hidden rounded-panel border border-rule bg-card-raised">
      <div className="flex items-center gap-2 bg-field-wash px-4 py-2.5">
        <span className="min-w-0 flex-1 text-body font-semibold">{soldier.name}</span>
        {soldier.personalNumber && <span className="serial text-meta">{soldier.personalNumber}</span>}
        {!soldier.isActive && <Tag tone="oxide">{t.releasedTag}</Tag>}
      </div>
      <ul>
        {soldier.lines.map((l, i) => (
          <LineRow key={`${l.itemId}:${l.serial ?? i}`} line={l} />
        ))}
      </ul>
    </li>
  );
}

/**
 * What is still signed on the battalion's soldiers right now, for one world. The totals by item (a column per company)
 * answer "what is the gap", the soldier cards below answer "who do I chase", and the files hand the same thing to the
 * רס"פ. Nothing here is a past date: a thing signed and not returned is the gap.
 */
export function OpenHoldingsPage({ world }: { world: OpenHoldingsWorld }) {
  const [company, setCompany] = useState('');
  const [query, setQuery] = useState('');
  const [itemId, setItemId] = useState<string | null>(null);
  const { data, isLoading, isFetching, isError, refetch } = useOpenHoldingsQuery({ world, company });

  const shown = useMemo(() => filterSoldiers(data?.soldiers ?? [], query, itemId), [data, query, itemId]);
  const picked = data?.totals.find((x) => x.itemId === itemId);

  const columns = useMemo(() => {
    const present = new Set((data?.totals ?? []).flatMap((x) => Object.keys(x.byCompany)));
    return (data?.companies ?? []).filter((c) => present.has(c.code));
  }, [data]);

  const nameOf = (code: string): string => data?.companies.find((c) => c.code === code)?.name ?? code;
  const base = `/api/reports/open-holdings/${world}`;
  const qs = company ? `?company=${encodeURIComponent(company)}` : '';

  const outstanding = data?.soldiers.reduce((n, s) => n + s.outstanding, 0) ?? 0;
  const stored = data?.soldiers.reduce((n, s) => n + s.stored, 0) ?? 0;
  const released = data?.soldiers.filter((s) => !s.isActive).length ?? 0;

  const groups = useMemo(() => {
    const codes = [...new Set(shown.map((s) => s.company))].sort((a, b) => (data?.companies.findIndex((c) => c.code === a) ?? 0) - (data?.companies.findIndex((c) => c.code === b) ?? 0));
    return codes.map((code) => {
      const mine = shown.filter((s) => s.company === code);
      return { code, active: mine.filter((s) => s.isActive), gone: mine.filter((s) => !s.isActive) };
    });
  }, [shown, data]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-bold">{t.title(t.worlds[world])}</h1>
          <p className="mt-1 text-ink-soft">{t.subtitle}</p>
          {data && <p className="mt-1 text-meta text-graphite">{t.generated(formatDateTime(data.generatedAt))}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => window.open(`${base}/pdf${qs}`, '_blank')} disabled={!data}>
            {t.pdf}
          </Button>
          <Button variant="quiet" onClick={() => window.location.assign(`${base}/xlsx${qs}`)} disabled={!data}>
            {t.excel}
          </Button>
        </div>
      </div>

      <Panel busy={isFetching && !isLoading}>
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label={t.company}
            value={company}
            onChange={(next) => {
              setCompany(next);
              setItemId(null);
            }}
            options={[{ value: '', label: t.allCompanies }, ...(data?.companies ?? []).map((c) => ({ value: c.code, label: c.name }))]}
          />
          <SearchField value={query} onSearch={setQuery} placeholder={t.search} className="sm:col-span-1 lg:col-span-3" />
        </div>
      </Panel>

      {isLoading ? (
        <Skeleton rows={6} />
      ) : isError || !data ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : data.soldiers.length === 0 ? (
        <Panel>
          <EmptyState>{t.none}</EmptyState>
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={t.outstanding} value={outstanding} tone="oxide" />
            <Kpi label={t.stored} value={stored} tone="brass" />
            <Kpi label={t.soldiers} value={data.soldiers.length} tone="field" />
            <Kpi label={t.released} value={released} tone="oxide" />
          </div>

          <Panel title={t.totalsTitle} action={<span className="text-meta text-graphite">{t.totalsHint}</span>}>
            <TableScroll flow>
              <table className="row-hover w-full">
                <thead>
                  <tr>
                    <Th>{t.item}</Th>
                    {columns.map((c) => (
                      <Th key={c.code} numeric>
                        {c.name}
                      </Th>
                    ))}
                    <Th numeric>{t.total}</Th>
                    <Th numeric>{t.stored}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.totals.map((row) => (
                    <tr key={row.itemId} className={itemId === row.itemId ? 'bg-field-wash' : ''}>
                      <Td className="font-semibold">
                        <button
                          type="button"
                          aria-pressed={itemId === row.itemId}
                          onClick={() => setItemId(itemId === row.itemId ? null : row.itemId)}
                          className="min-h-11 w-full touch-manipulation text-start"
                        >
                          {row.item}
                        </button>
                      </Td>
                      {columns.map((c) => (
                        <Td key={c.code} numeric>
                          {row.byCompany[c.code]?.outstanding || <span className="text-graphite">·</span>}
                        </Td>
                      ))}
                      <Td numeric className="font-bold">
                        {row.outstanding}
                      </Td>
                      <Td numeric>{row.stored > 0 ? <Tag tone="brass">{row.stored}</Tag> : <span className="text-graphite">·</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Panel>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-title font-bold">{t.soldiersTitle}</h2>
              {picked && (
                <Button variant="quiet" size="sm" onClick={() => setItemId(null)}>
                  {t.filteredBy(picked.item)} · {t.clearFilter}
                </Button>
              )}
              <span className="text-meta text-graphite">{t.soldierCount(shown.length)}</span>
            </div>
            {groups.length === 0 ? (
              <Panel>
                <EmptyState>{t.noMatch}</EmptyState>
              </Panel>
            ) : (
              groups.map((g) => (
                <section key={g.code} className="space-y-2">
                  {(data.company === '' || g.gone.length > 0) && <h3 className="text-body font-bold text-field-dark">{nameOf(g.code)}</h3>}
                  <ul className="grid gap-3 lg:grid-cols-2">
                    {g.active.map((s) => (
                      <SoldierCard key={s.id} soldier={s} />
                    ))}
                  </ul>
                  {g.gone.length > 0 && (
                    <>
                      <h4 className="pt-1 text-meta font-bold text-oxide">{t.releasedSection(g.gone.length)}</h4>
                      <ul className="grid gap-3 lg:grid-cols-2">
                        {g.gone.map((s) => (
                          <SoldierCard key={s.id} soldier={s} />
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
