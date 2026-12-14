import { useMemo, useState, type CSSProperties } from 'react';
import {
  useAttentionAssignMutation,
  useAttentionDismissMutation,
  useAttentionQuery,
  useAttentionResolveConflictMutation,
  useAttentionSetSerialMutation,
  useAttentionStockAlignMutation,
  useAttentionStockCountMutation,
  useAttentionStockSerialMutation,
  useItemsQuery,
  useUpdateSoldierMutation,
} from '../../lib/api';
import { apiErrorMessage, Button, Panel, SearchField, Select, Spinner, Tag, TextField, formatDateTime } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { AttentionList, AttentionPerson } from '../../lib/types';
import { isKitItem } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';

const t = he.attention;

type Kind = keyof AttentionList['counts'] extends infer K ? Exclude<K, 'total'> : never;
const KINDS: readonly Kind[] = ['missingSerial', 'stockGap', 'needsItem', 'serialConflict', 'missingPersonalNumber'];

/** One card of the list: who it is about, what is wrong, and the action that settles it right there. */
function Card({ index, person, tag, children }: { index: number; person: AttentionPerson; tag: string; children: React.ReactNode }) {
  const { nameOf } = useCompanies();
  return (
    <li className="qm-row space-y-2.5 px-4 py-3.5" style={{ '--i': Math.min(index, 12) } as CSSProperties}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="font-semibold">{person.name}</span>
          {person.company && <span className="text-micro text-graphite"> · {nameOf(person.company)}</span>}
        </div>
        <Tag tone="brass">{tag}</Tag>
      </div>
      {children}
    </li>
  );
}

/** A one-field form: the field and its button on one row, Enter submits, the error stays under it. */
function InlineForm({ label, value, onChange, button, busy, onSubmit, inputMode, error }: { label: string; value: string; onChange: (v: string) => void; button: string; busy: boolean; onSubmit: () => void; inputMode?: 'numeric' | 'text'; error: string | null }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !busy) onSubmit();
      }}
      className="space-y-1"
    >
      <div className="flex items-end gap-2">
        <TextField label={label} value={value} onChange={onChange} dir="ltr" inputMode={inputMode} required className="min-w-0 flex-1" error={error ?? undefined} />
        <Button type="submit" disabled={busy || !value.trim()}>
          {button}
        </Button>
      </div>
    </form>
  );
}

function MissingSerialCard({ row, index }: { row: AttentionList['missingSerial'][number]; index: number }) {
  const toast = useToast();
  const [serial, setSerial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [save, { isLoading }] = useAttentionSetSerialMutation();
  async function submit(): Promise<void> {
    setError(null);
    const res = await save({ signatureId: row.signatureId, serial: serial.trim() });
    if ('error' in res) setError(apiErrorMessage(res.error) ?? t.failed);
    else toast.success({ title: t.fixed });
  }
  return (
    <Card index={index} person={row.soldier} tag={t.kinds.missingSerial}>
      <p className="text-meta text-ink-soft">
        <span className="font-semibold text-ink">{row.item.name}</span> · {t.signed(formatDateTime(row.signedAt))}
        {row.receiptNo ? ` · ${t.receipt(row.receiptNo)}` : ''}
      </p>
      <InlineForm label={t.serialLabel} value={serial} onChange={setSerial} button={t.saveSerial} busy={isLoading} onSubmit={() => void submit()} error={error} />
    </Card>
  );
}

/** A serial item whose number and מסדים disagree: add the missing ones, count the ones already written down, or fix the number. */
function StockGapCard({ row, index, isAdmin }: { row: AttentionList['stockGaps'][number]; index: number; isAdmin: boolean }) {
  const toast = useToast();
  const [serial, setSerial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [add, adding] = useAttentionStockSerialMutation();
  const [count, counting] = useAttentionStockCountMutation();
  const [align, aligning] = useAttentionStockAlignMutation();
  const missing = row.authorized - row.counted;
  const busy = adding.isLoading || counting.isLoading || aligning.isLoading;

  async function submit(): Promise<void> {
    setError(null);
    const res = await add({ itemId: row.itemId, serial: serial.trim() });
    if ('error' in res) return void setError(apiErrorMessage(res.error) ?? t.failed);
    setSerial('');
    toast.success({ title: t.fixed });
  }
  async function run(action: typeof count | typeof align): Promise<void> {
    const res = await action({ itemId: row.itemId });
    if ('error' in res) toast.error({ title: t.failed, detail: apiErrorMessage(res.error) ?? undefined });
    else toast.success({ title: t.fixed });
  }

  return (
    <Card index={index} person={{ id: null, name: row.itemName, company: null }} tag={missing > 0 ? t.stockMissing(missing) : t.stockSurplus(-missing)}>
      <p className="text-meta text-ink-soft">{t.stockLine(row.authorized, row.counted)}</p>
      {missing > 0 && <InlineForm label={t.serialLabel} value={serial} onChange={setSerial} button={t.addStockSerial} busy={busy} onSubmit={() => void submit()} error={error} />}
      <div className="flex flex-wrap gap-2">
        {missing > 0 && row.uncounted > 0 && (
          <Button onClick={() => void run(count)} disabled={busy}>
            {t.countRegistered(Math.min(missing, row.uncounted))}
          </Button>
        )}
        {isAdmin && (
          <Button variant="quiet" onClick={() => void run(align)} disabled={busy}>
            {t.alignStock(row.counted)}
          </Button>
        )}
      </div>
    </Card>
  );
}

function NeedsItemCard({ row, index, items }: { row: AttentionList['needsItem'][number]; index: number; items: { value: string; label: string }[] }) {
  const toast = useToast();
  const [itemId, setItemId] = useState('');
  const [assign, assigning] = useAttentionAssignMutation();
  const [dismiss, dismissing] = useAttentionDismissMutation();
  async function run(action: 'assign' | 'dismiss'): Promise<void> {
    const res = action === 'assign' ? await assign({ issueId: row.issueId, itemId }) : await dismiss({ issueId: row.issueId });
    if ('error' in res) toast.error({ title: t.failed, detail: apiErrorMessage(res.error) ?? undefined });
    else toast.success({ title: t.fixed });
  }
  return (
    <Card index={index} person={row.soldier} tag={t.kinds.needsItem}>
      <p className="text-meta text-ink-soft">
        {row.detail} <span className="text-graphite">· {t.atRow(row.rowNumber)}</span>
        {row.receiptNo ? ` · ${t.receipt(row.receiptNo)}` : ''}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Select value={itemId} onChange={setItemId} options={[{ value: '', label: t.pickItem }, ...items]} className="min-w-0 flex-1" />
        <Button onClick={() => void run('assign')} disabled={!itemId || assigning.isLoading || dismissing.isLoading}>
          {t.register}
        </Button>
        <Button variant="quiet" onClick={() => void run('dismiss')} disabled={assigning.isLoading || dismissing.isLoading}>
          {t.dismiss}
        </Button>
      </div>
    </Card>
  );
}

function ConflictCard({ group, index }: { group: AttentionList['serialConflicts'][number]; index: number }) {
  const toast = useToast();
  const [resolve, { isLoading }] = useAttentionResolveConflictMutation();
  async function pick(soldierId?: string): Promise<void> {
    const res = await resolve({ itemId: group.itemId, serial: group.serial, ...(soldierId ? { soldierId } : {}) });
    if ('error' in res) toast.error({ title: t.failed, detail: apiErrorMessage(res.error) ?? undefined });
    else toast.success({ title: t.fixed });
  }
  const who = group.claimants[0]?.soldier ?? { id: null, name: '', company: null };
  return (
    <Card index={index} person={{ ...who, name: t.conflictTitle(group.itemName, group.serial, group.claimants.length), company: null }} tag={t.kinds.serialConflict}>
      <p className="text-meta text-ink-soft">{t.conflictAsk}</p>
      <div className="flex flex-wrap gap-2">
        {group.claimants.map((c) => (
          <Button key={c.issueId} onClick={() => void pick(c.soldier.id ?? undefined)} disabled={isLoading || !c.soldier.id}>
            {t.holds(c.soldier.name)}
          </Button>
        ))}
        <Button variant="quiet" onClick={() => void pick()} disabled={isLoading}>
          {t.nobody}
        </Button>
      </div>
      <p className="text-micro text-graphite">{group.claimants.map((c) => `${c.soldier.name}: ${t.atRow(c.rowNumber)}`).join(' · ')}</p>
    </Card>
  );
}

function PersonalNumberCard({ row, index }: { row: AttentionList['missingPersonalNumber'][number]; index: number }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [save, { isLoading }] = useUpdateSoldierMutation();
  async function submit(): Promise<void> {
    setError(null);
    const res = await save({ id: row.soldier.id, personalNumber: value.trim() });
    if ('error' in res) setError(apiErrorMessage(res.error) ?? t.failed);
    else toast.success({ title: t.fixed });
  }
  return (
    <Card index={index} person={row.soldier} tag={t.kinds.missingPersonalNumber}>
      <p className="text-meta text-ink-soft">{t.itemCount(row.itemCount)}</p>
      <InlineForm label={t.personalNumber} value={value} onChange={setValue} button={t.savePn} busy={isLoading} onSubmit={() => void submit()} inputMode="numeric" error={error} />
    </Card>
  );
}

/**
 * דרוש טיפול: everything an import left for a person to decide, in one list. The top shows how many there are of each
 * kind (tap one to see only it), a search and a company narrow it further, and every card carries the action that settles
 * it in place. A settled card leaves the list; nothing here blocks the rest of the work.
 */
export function AttentionPage({ isAdmin }: { isAdmin: boolean }) {
  const { data, isLoading } = useAttentionQuery();
  const items = useItemsQuery();
  const { options: companyOptions } = useCompanies();
  const [kind, setKind] = useState<Kind | ''>('');
  const [q, setQ] = useState('');
  const [company, setCompany] = useState('');

  const itemOptions = useMemo(() => (items.data ?? []).filter((i) => !isKitItem(i)).map((i) => ({ value: i.id, label: i.name })), [items.data]);

  const filtered = useMemo(() => {
    if (!data) return null;
    const needle = normalizeSearch(q);
    const hit = (person: AttentionPerson, ...extra: (string | null | undefined)[]): boolean =>
      (!company || person.company === company) && (!needle || [person.name, ...extra].some((v) => v && normalizeSearch(v).includes(needle)));
    return {
      missingSerial: data.missingSerial.filter((r) => hit(r.soldier, r.item.name)),
      stockGap: data.stockGaps.filter((r) => hit({ id: null, name: r.itemName, company: null })),
      needsItem: data.needsItem.filter((r) => hit(r.soldier, r.serial, r.detail)),
      serialConflict: data.serialConflicts.filter((g) => g.claimants.some((c) => hit(c.soldier, g.itemName, g.serial))),
      missingPersonalNumber: data.missingPersonalNumber.filter((r) => hit(r.soldier)),
    };
  }, [data, q, company]);

  if (isLoading || !data || !filtered) return <Spinner />;

  const shownKinds = kind ? [kind] : KINDS;
  const shownCount = shownKinds.reduce((n, k) => n + filtered[k].length, 0);
  const totalCount = shownKinds.reduce((n, k) => n + data.counts[k === 'serialConflict' ? 'serialConflict' : k], 0);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>

      {data.counts.total === 0 ? (
        <Panel>
          <div className="stock-pop flex flex-col items-center gap-2 px-4 py-12 text-center">
            <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-field-wash text-title text-field-dark">
              ✓
            </span>
            <p className="text-lead font-semibold text-field-dark">{t.empty}</p>
            <p className="text-meta text-graphite">{t.emptyBody}</p>
          </div>
        </Panel>
      ) : (
        <>
          <div role="radiogroup" aria-label={t.title} className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            {[{ id: '' as const, label: t.all, count: data.counts.total }, ...KINDS.map((k) => ({ id: k, label: t.kinds[k], count: data.counts[k] }))].map((o) => (
              <button
                key={o.id || 'all'}
                type="button"
                role="radio"
                aria-checked={kind === o.id}
                disabled={o.id !== '' && o.count === 0}
                onClick={() => setKind(o.id)}
                className={`min-h-16 touch-manipulation rounded-ctl border px-3 py-2 text-start transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none disabled:opacity-40 ${
                  kind === o.id ? 'border-field bg-field-wash' : 'border-rule bg-card-raised hover:bg-card'
                }`}
              >
                <div className={`text-title font-bold tabular-nums ${o.count > 0 ? 'text-brass' : 'text-field-dark'}`}>{o.count}</div>
                <div className="text-micro text-graphite">{o.label}</div>
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <SearchField value={q} onSearch={setQ} placeholder={t.search} debounceMs={0} className="w-full" />
            <Select value={company} onChange={setCompany} options={[{ value: '', label: t.allCompanies }, ...companyOptions]} />
          </div>
          <p className="text-meta text-graphite" aria-live="polite">
            {t.shown(shownCount, totalCount)}
          </p>

          {shownCount === 0 && <p className="rounded-panel border border-dashed border-rule-strong px-4 py-8 text-center text-graphite">{t.nothingMatches}</p>}

          {shownKinds.map((k) =>
            filtered[k].length === 0 ? null : (
              <Panel key={k} title={`${t.kinds[k]} (${filtered[k].length})`}>
                <p className="px-4 pt-3 text-meta text-ink-soft">{t.kindHelp[k]}</p>
                <ul className="divide-y divide-rule">
                  {k === 'missingSerial' && filtered.missingSerial.map((r, i) => <MissingSerialCard key={r.signatureId} row={r} index={i} />)}
                  {k === 'stockGap' && filtered.stockGap.map((r, i) => <StockGapCard key={r.itemId} row={r} index={i} isAdmin={isAdmin} />)}
                  {k === 'needsItem' && filtered.needsItem.map((r, i) => <NeedsItemCard key={r.issueId} row={r} index={i} items={itemOptions} />)}
                  {k === 'serialConflict' && filtered.serialConflict.map((g, i) => <ConflictCard key={`${g.itemId}|${g.serial}`} group={g} index={i} />)}
                  {k === 'missingPersonalNumber' && filtered.missingPersonalNumber.map((r, i) => <PersonalNumberCard key={r.soldier.id} row={r} index={i} />)}
                </ul>
              </Panel>
            ),
          )}
        </>
      )}
    </div>
  );
}
