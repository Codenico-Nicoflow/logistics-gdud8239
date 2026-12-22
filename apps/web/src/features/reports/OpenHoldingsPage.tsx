import { useMemo, useState, type ReactNode } from 'react';
import { useOpenHoldingsQuery } from '../../lib/api';
import { Button, Checkbox, EmptyState, ErrorState, formatDateTime, Panel, SearchField, Select, Skeleton, Tag } from '../../components/ui';
import { he } from '../../i18n/he';
import type { AuthUser, OpenHoldingLine, OpenHoldingSoldier, OpenHoldingsReport, OpenHoldingsWorld } from '../../lib/types';
import { filterSoldiers, mergeWorlds, type MergedSoldier } from './openHoldingsFilter';
import { useModules } from '../modules/useModules';
import { canUseDomain } from '../../lib/domainAccess';

const t = he.openHoldings;

type Mode = 'item' | 'soldier';

/** The list rides in the file's link, so the API caps it (150); the screen says so instead of sending a link it would refuse. */
const MAX_CHOSEN = 150;

function Kpi({ label, value, tone }: { label: string; value: number; tone: 'oxide' | 'brass' | 'field' }) {
  const color = { oxide: 'text-oxide', brass: 'text-brass', field: 'text-field-dark' }[tone];
  return (
    <div className="rounded-panel border border-rule bg-card-raised px-3 py-3 text-center">
      <div className={`text-display font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-meta text-graphite">{label}</div>
    </div>
  );
}

/** What a line holds: a מסד reads as itself, anything else as a quantity, with a stored part marked apart. */
function Amount({ line }: { line: OpenHoldingLine }) {
  return (
    <>
      {line.serial ? <span className="serial">{line.serial}</span> : line.outstanding > 0 && <span className="font-semibold tabular-nums">{t.pieces(line.outstanding)}</span>}
      {line.stored > 0 && <Tag tone="brass">{line.serial ? t.storedTag : `${t.storedTag} ${line.stored}`}</Tag>}
    </>
  );
}

/** One world's lines under a titled band: green for נשקיה, brass for אפסנאות, each named in words. */
function WorldBlock({ world, mine }: { world: OpenHoldingsWorld; mine: OpenHoldingSoldier | null }) {
  const tone = world === 'armory' ? 'bg-field text-white' : 'bg-brass text-white';
  return (
    <div className="border-t border-rule/60">
      <div className={`px-4 py-1 text-meta font-bold ${tone}`}>{t.worlds[world]}</div>
      {mine ? (
        <ul>
          {mine.lines.map((l, i) => (
            <li key={`${l.itemId}:${l.serial ?? i}`} className="flex items-center gap-2 border-t border-rule/60 px-4 py-2 text-body first:border-t-0">
              <span className="min-w-0 flex-1">{l.item}</span>
              <Amount line={l} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-2 text-meta text-graphite">{t.nothingIn(t.worlds[world])}</p>
      )}
    </div>
  );
}

function SoldierCard({ soldier, checked, onToggle, both }: { soldier: OpenHoldingSoldier; checked: boolean; onToggle: () => void; both?: MergedSoldier['byWorld'] }) {
  return (
    <li className={`overflow-hidden rounded-panel border bg-card-raised ${checked ? 'border-field' : 'border-rule'}`}>
      <div className="flex items-center gap-2 bg-field-wash px-4 py-2.5">
        {/* The whole padded label is the touch target, not just the small box. */}
        <label className="-m-2 flex min-h-11 min-w-11 cursor-pointer items-center justify-center p-2">
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label={t.selectSoldier(soldier.name)} className="h-5 w-5 accent-[var(--field)]" />
        </label>
        <span className="min-w-0 flex-1 text-body font-semibold">{soldier.name}</span>
        {soldier.personalNumber && <span className="serial text-meta">{soldier.personalNumber}</span>}
        {!soldier.isActive && <Tag tone="oxide">{t.releasedTag}</Tag>}
      </div>
      {both ? (
        <>
          <WorldBlock world="armory" mine={both.armory} />
          <WorldBlock world="quartermaster" mine={both.quartermaster} />
        </>
      ) : (
        <ul>
          {soldier.lines.map((l, i) => (
            <li key={`${l.itemId}:${l.serial ?? i}`} className="flex items-center gap-2 border-t border-rule/60 px-4 py-2 text-body first:border-t-0">
              <span className="min-w-0 flex-1">{l.item}</span>
              <Amount line={l} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Soldiers grouped by company, the released ones set apart at the end of each. */
function Grouped({ soldiers, companies, showCompany, children }: { soldiers: OpenHoldingSoldier[]; companies: OpenHoldingsReport['companies']; showCompany: boolean; children: (s: OpenHoldingSoldier) => ReactNode }) {
  const nameOf = (code: string): string => companies.find((c) => c.code === code)?.name ?? code;
  const codes = [...new Set(soldiers.map((s) => s.company))].sort((a, b) => companies.findIndex((c) => c.code === a) - companies.findIndex((c) => c.code === b));
  return (
    <div className="space-y-4">
      {codes.map((code) => {
        const mine = soldiers.filter((s) => s.company === code);
        const active = mine.filter((s) => s.isActive);
        const gone = mine.filter((s) => !s.isActive);
        return (
          <section key={code} className="space-y-2">
            {(showCompany || gone.length > 0) && <h3 className="text-body font-bold text-field-dark">{nameOf(code)}</h3>}
            <ul className="space-y-2 lg:space-y-0 lg:grid lg:gap-3">{active.map(children)}</ul>
            {gone.length > 0 && (
              <>
                <h4 className="pt-1 text-meta font-bold text-oxide">{t.releasedSection(gone.length)}</h4>
                <ul className="space-y-2 lg:space-y-0 lg:grid lg:gap-3">{gone.map(children)}</ul>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** A soldier on an item's page: the item is already the title, so only who, and what exactly (מסד or quantity). */
function HolderRow({ soldier }: { soldier: OpenHoldingSoldier }) {
  return (
    <li className="rounded-panel border border-rule bg-card-raised px-4 py-2.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-body font-semibold">{soldier.name}</span>
        {soldier.personalNumber && <span className="serial text-meta">{soldier.personalNumber}</span>}
        {!soldier.isActive && <Tag tone="oxide">{t.releasedTag}</Tag>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {soldier.lines.map((l, i) => (
          <span key={`${l.serial ?? i}`} className="inline-flex items-center gap-1.5">
            <Amount line={l} />
          </span>
        ))}
      </div>
    </li>
  );
}

/**
 * What is still signed on the battalion's soldiers right now, for one world. By item it answers "what is the gap": the
 * item list is the master, and opening one lists everyone signed on it (on a phone the two take turns, as in חתימות).
 * By soldier it answers "who do I chase", and it is what the רס"פ's file prints. Nothing here is a past date.
 */
export function OpenHoldingsPage({ world, user }: { world: OpenHoldingsWorld; user?: AuthUser }) {
  const [company, setCompany] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('item');
  const [itemId, setItemId] = useState<string | null>(null);
  // Chosen soldiers for the file. Kept across the company filter and the view switch: it is a basket, not a filter.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const { data, isLoading, isFetching, isError, refetch } = useOpenHoldingsQuery({ world, company });
  // Offered only to someone who works in both worlds (and whose battalion has אפסנאות on); off unless asked, since most days it is one world.
  const { isOn } = useModules();
  const canBoth = !!user && canUseDomain(user, 'armory') && canUseDomain(user, 'quartermaster') && isOn('quartermaster');
  const [alsoOther, setAlsoOther] = useState(false);
  const both = canBoth && alsoOther;
  const otherWorld: OpenHoldingsWorld = world === 'armory' ? 'quartermaster' : 'armory';
  const other = useOpenHoldingsQuery({ world: otherWorld, company }, { skip: !both });

  // Two separate reads joined here by soldier: the server never mixes the worlds in one query.
  const armoryRep = world === 'armory' ? data : other.data;
  const qmRep = world === 'quartermaster' ? data : other.data;
  const merged = useMemo<MergedSoldier[]>(() => {
    if (!both || !armoryRep || !qmRep) return [];
    return mergeWorlds(filterSoldiers(armoryRep.soldiers, query, null), filterSoldiers(qmRep.soldiers, query, null), armoryRep.soldiers, qmRep.soldiers);
  }, [both, armoryRep, qmRep, query]);
  const pool = useMemo<OpenHoldingSoldier[]>(
    () => (both ? mergeWorlds(armoryRep?.soldiers ?? [], qmRep?.soldiers ?? [], armoryRep?.soldiers ?? [], qmRep?.soldiers ?? []) : (data?.soldiers ?? [])),
    [both, armoryRep, qmRep, data],
  );
  const bothLoading = both && other.isLoading;

  const base = `/api/reports/open-holdings/${both ? 'both' : world}`;
  const qs = company ? `?company=${encodeURIComponent(company)}` : '';

  const matching = useMemo<OpenHoldingSoldier[]>(() => (both ? merged : filterSoldiers(data?.soldiers ?? [], query, null)), [both, merged, data, query]);
  // An item is listed when the search finds it: by its own name, or through a soldier or מסד that holds it.
  const items = useMemo(() => {
    if (!query) return data?.totals ?? [];
    const found = new Set(matching.flatMap((s) => s.lines.map((l) => l.itemId)));
    return (data?.totals ?? []).filter((row) => found.has(row.itemId));
  }, [data, matching, query]);
  const picked = data?.totals.find((row) => row.itemId === itemId) ?? null;
  const holders = useMemo(() => (itemId ? filterSoldiers(data?.soldiers ?? [], query, itemId) : []), [data, query, itemId]);

  // Only companies that have something signed: a file with nothing in it is not worth a button.
  const pdfCompanies = useMemo(() => {
    const used = new Set(pool.map((s) => s.company));
    return (data?.companies ?? []).filter((c) => used.has(c.code));
  }, [data, pool]);

  // A file per company: the chosen soldiers of each, or the company whole when nobody is chosen.
  const files = useMemo(() => {
    const picks = pool.filter((s) => chosen.has(s.id));
    if (picks.length === 0) {
      return (company ? (data?.companies ?? []).filter((c) => c.code === company) : pdfCompanies).map((c) => ({ ...c, ids: null as string[] | null }));
    }
    return (data?.companies ?? [])
      .map((c) => ({ ...c, ids: picks.filter((s) => s.company === c.code).map((s) => s.id) }))
      .filter((c) => c.ids.length > 0);
  }, [data, pool, chosen, company, pdfCompanies]);
  const chosenInView = pool.filter((s) => chosen.has(s.id));
  const toggle = (id: string): void =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const chosenQs = chosenInView.length > 0 ? `${qs ? '&' : '?'}soldierIds=${chosenInView.map((s) => s.id).join(',')}` : '';

  const outstanding = pool.reduce((n, s) => n + s.outstanding, 0);
  const stored = pool.reduce((n, s) => n + s.stored, 0);
  const released = pool.filter((s) => !s.isActive).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-bold">{t.title(t.worlds[world])}</h1>
          <p className="mt-1 text-ink-soft">{t.subtitle}</p>
          {data && <p className="mt-1 text-meta text-graphite">{t.generated(formatDateTime(data.generatedAt))}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* One file per company: with one picked it is that company's button, with "all" there is one per company. */}
          {files.map((c) => (
            <Button
              key={c.code}
              disabled={(c.ids?.length ?? 0) > MAX_CHOSEN}
              onClick={() => window.open(`${base}/pdf?company=${encodeURIComponent(c.code)}${c.ids ? `&soldierIds=${c.ids.join(',')}` : ''}`, '_blank')}
            >
              {c.ids ? (both ? t.pdfOfBothChosen(c.name, c.ids.length) : t.pdfOfChosen(c.name, c.ids.length)) : both ? t.pdfOfBoth(c.name) : t.pdfOf(c.name)}
            </Button>
          ))}
          <Button variant="quiet" onClick={() => window.location.assign(`${base}/xlsx${qs}${chosenQs}`)} disabled={!data || chosenInView.length > MAX_CHOSEN}>
            {t.excel}
          </Button>
        </div>
      </div>

      <Panel busy={isFetching && !isLoading}>
        {/* Both controls carry a label so the field and the dropdown share one baseline instead of the search sitting high. */}
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-[14rem_1fr]">
          <Select
            label={t.company}
            value={company}
            onChange={(next) => {
              setCompany(next);
              setItemId(null);
            }}
            options={[{ value: '', label: t.allCompanies }, ...(data?.companies ?? []).map((c) => ({ value: c.code, label: c.name }))]}
          />
          <div>
            <span className="mb-1 block text-meta font-semibold text-ink-soft">{t.searchLabel}</span>
            <SearchField value={query} onSearch={setQuery} placeholder={t.search} debounceMs={0} />
          </div>
          {canBoth && (
            <div className="sm:col-span-2">
              <Checkbox checked={alsoOther} onChange={setAlsoOther} label={t.alsoOther(t.worlds[otherWorld])} hint={t.alsoOtherHint} />
            </div>
          )}
        </div>
      </Panel>

      {isLoading || bothLoading ? (
        <Skeleton rows={6} />
      ) : isError || !data || (both && other.isError) ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : pool.length === 0 ? (
        <Panel>
          <EmptyState>{t.none}</EmptyState>
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={t.outstanding} value={outstanding} tone="oxide" />
            <Kpi label={t.stored} value={stored} tone="brass" />
            <Kpi label={t.soldiers} value={pool.length} tone="field" />
            <Kpi label={t.released} value={released} tone="oxide" />
          </div>

          <div role="tablist" className="flex w-full rounded-full border border-rule-strong bg-card-raised p-1 sm:inline-flex sm:w-auto">
            {(['item', 'soldier'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-12 flex-1 touch-manipulation rounded-full px-5 text-body font-semibold transition-[background-color,color] duration-200 motion-reduce:transition-none ${mode === m ? 'bg-field text-white shadow-lift' : 'text-ink-soft hover:text-ink'}`}
              >
                {m === 'item' ? t.byItem : t.bySoldier}
              </button>
            ))}
          </div>

          {mode === 'soldier' ? (
            matching.length === 0 ? (
              <Panel>
                <EmptyState>{t.noMatch}</EmptyState>
              </Panel>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="quiet" size="sm" onClick={() => setChosen(new Set([...chosen, ...matching.map((s) => s.id)]))}>
                    {t.selectShown(matching.length)}
                  </Button>
                  {chosenInView.length > 0 ? (
                    <Button variant="quiet" size="sm" onClick={() => setChosen(new Set())}>
                      {t.clearSelection(chosenInView.length)}
                    </Button>
                  ) : (
                    <span className="text-meta text-graphite">{t.selectHint}</span>
                  )}
                  {chosenInView.length > MAX_CHOSEN && <span className="text-meta font-semibold text-oxide">{t.tooManyChosen(MAX_CHOSEN)}</span>}
                </div>
                <Grouped soldiers={matching} companies={data.companies} showCompany={data.company === ''}>
                  {(s) => <SoldierCard key={s.id} soldier={s} checked={chosen.has(s.id)} onToggle={() => toggle(s.id)} both={both ? (s as MergedSoldier).byWorld : undefined} />}
                </Grouped>
              </>
            )
          ) : (
            // On a phone the list and an item's page take turns; a desktop shows both, as חתימות does.
            <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
              <div className={picked ? 'hidden lg:block' : ''}>
                {items.length === 0 ? (
                  <Panel>
                    <EmptyState>{t.noMatch}</EmptyState>
                  </Panel>
                ) : (
                  <ul className="space-y-2">
                    {items.map((row) => {
                      const perCompany = data.companies.filter((c) => (row.byCompany[c.code]?.outstanding ?? 0) + (row.byCompany[c.code]?.stored ?? 0) > 0);
                      return (
                        <li key={row.itemId}>
                          <button
                            type="button"
                            aria-pressed={itemId === row.itemId}
                            onClick={() => setItemId(row.itemId)}
                            className={`flex min-h-16 w-full touch-manipulation items-center gap-3 rounded-panel border px-4 py-3 text-start transition-colors duration-200 motion-reduce:transition-none ${itemId === row.itemId ? 'border-field bg-field-wash' : 'border-rule bg-card-raised hover:bg-field-wash/50'}`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-body font-semibold">{row.item}</span>
                              <span className="mt-0.5 block text-meta text-graphite">
                                {perCompany.map((c) => `${c.name} ${row.byCompany[c.code]?.outstanding ?? 0}`).join(' · ')}
                              </span>
                            </span>
                            <span className="text-end">
                              <span className="block text-display font-bold leading-none tabular-nums text-oxide">{row.outstanding}</span>
                              {row.stored > 0 && <span className="mt-1 block text-micro font-semibold text-brass">{t.storedTag} {row.stored}</span>}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {picked ? (
                <div className="space-y-3">
                  <Button variant="quiet" onClick={() => setItemId(null)} className="w-full lg:hidden">
                    {t.backToItems}
                  </Button>
                  <Panel title={t.holdersOf(picked.item)} action={<span className="text-meta text-graphite">{t.itemSummary(picked.outstanding, picked.stored)}</span>}>
                    <div className="px-4 py-4">
                      {holders.length === 0 ? (
                        <EmptyState>{t.noMatch}</EmptyState>
                      ) : (
                        <Grouped soldiers={holders} companies={data.companies} showCompany={data.company === '' || holders.some((h) => !h.isActive)}>
                          {(s) => <HolderRow key={s.id} soldier={s} />}
                        </Grouped>
                      )}
                    </div>
                  </Panel>
                </div>
              ) : (
                <Panel className="hidden lg:block">
                  <EmptyState>{t.pickItem}</EmptyState>
                </Panel>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
