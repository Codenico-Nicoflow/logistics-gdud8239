import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { useLocation } from 'react-router-dom';
import {
  useIssueFormQuery,
  useIssueFormsQuery,
  useItemsQuery,
  useReissueIssueFormMutation,
  useReissueWithoutFormMutation,
  useReturnAllOfSoldierMutation,
  useSignatureHoldersQuery,
  useSoldierQuery,
  useUpdateIssueFormMutation,
} from '../../lib/api';
import {
  apiErrorMessage,
  Button,
  CategoryDot,
  EmptyState,
  SearchField,
  Modal,
  Panel,
  Select,
  Serial,
  Spinner,
  Tag,
  TableScroll,
  Td,
  Th,
  TextField,
  formatDateTime,
} from '../../components/ui';
import { useToast } from '../../components/toast';
import { StoreDialog, storedQty, type StorableSignature } from '../ifsun/StoreDialog';
import { he } from '../../i18n/he';
import { HolderItemFilter, type ItemMatch } from './HolderItemFilter';
import {
  type AuthUser,
  type Company,
  type IssueForm,
  type HolderSignature,
  type SignatureHolder,
  type SoldierSummary,
} from '../../lib/types';
import { BasketStep, newLine, type BasketLine } from '../issue/BasketStep';
import { SignStep } from '../issue/SignStep';
import { basketLineSchema } from '../issue/issueDraft';
import { useFlowSteps } from '../../lib/useFlowSteps';
import { clearLocalDraft, readLocalDraft, useDraftScope, writeLocalDraft } from '../../lib/localDraft';

const REISSUE_STEPS = ['basket', 'sign'] as const;
type ReissueStep = (typeof REISSUE_STEPS)[number];
/**
 * An unsigned re-issue, per soldier, so closing the dialog (or a back swipe past it) never costs the edit. Tied to
 * what he held when it was made: once his signatures change, the old edit would undo someone else's handover.
 */
const reissueDraftSchema = z.object({
  basis: z.string(),
  lines: z.array(basketLineSchema),
  receiptNo: z.string(),
  notes: z.string(),
});
const reissueDraftName = (soldierId: string): string => `reissue:${soldierId}`;
import { CompanyPrint } from './CompanyPrint';
import { storedAtRisk } from './storedAtRisk';
import { useCompanies } from '../companies/useCompanies';
import { useHistorySelection } from '../../lib/useHistorySelection';
import { useUrlTab } from '../../lib/useUrlTab';

const PAGE_SIZE = 100;

/**
 * Handed over through router state (not the address, which would put a name in the URL) when ניפוק sends
 * someone here: the soldier to open, and the search that brings him into the list.
 */
export type DocumentsLocationState = { soldierId: string; q: string };

function asDocumentsState(value: unknown): DocumentsLocationState | null {
  if (typeof value !== 'object' || value === null) return null;
  const { soldierId, q } = value as Record<string, unknown>;
  return typeof soldierId === 'string' && typeof q === 'string' ? { soldierId, q } : null;
}

/** The filtered items this soldier holds, with quantities, so the list says why he is in it. */
function matchingItems(holder: SignatureHolder, itemIds: readonly string[]): string {
  const wanted = new Set(itemIds);
  const byName = new Map<string, number>();
  for (const s of holder.signatures) if (wanted.has(s.itemId)) byName.set(s.item.name, (byName.get(s.item.name) ?? 0) + s.quantity);
  return [...byName].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ');
}

/**
 * חתימות — one screen for everything about what a soldier has signed for:
 * pick him from the roster, then switch between "what he holds right now"
 * (open items, each with a זיכוי button) and "his latest signed 1008" (the
 * actual document, exactly as it looked at the end of ניפוק — openable,
 * printable, and editable on its header fields only). Used to be two
 * separate screens; folded into one since both answer "what's going on with
 * this guy's signatures" and splitting them just meant re-finding him twice.
 */
export function DocumentsPage({ user }: { user: AuthUser }) {
  const { nameOf, options: companyOptions } = useCompanies();
  const arrivedWith = asDocumentsState(useLocation().state);
  const [q, setQ] = useState(arrivedWith?.q ?? '');
  const [company, setCompany] = useState<Company | ''>('');
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [match, setMatch] = useState<ItemMatch>('any');
  const [selectedId, setSelectedId] = useHistorySelection('soldier', arrivedWith?.soldierId ?? null);

  const items = useItemsQuery();
  const { data, isLoading, isFetching } = useSignatureHoldersQuery({
    ...(q ? { q } : {}),
    ...(company ? { company } : {}),
    ...(itemIds.length > 0 ? { itemIds: itemIds.join(','), match } : {}),
    take: PAGE_SIZE,
  });

  const selected = data?.rows.find((h) => h.id === selectedId) ?? null;
  const canEditForm = user.role === 'admin' || user.role === 'logistics';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display font-bold">{he.documents.title}</h1>
      </div>

      {/* On a phone this is master/detail, one at a time: the list, and once a soldier is picked his
          details take the screen (with a way back) instead of appearing far below the list. A desktop
          shows both side by side as before. */}
      <Panel className={selected ? 'hidden lg:block' : ''}>
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <SearchField
            value={q}
            onSearch={setQ}
            placeholder={he.signatures.search}
            className="lg:col-span-2"
          />
          <Select
            value={company}
            onChange={setCompany}
            options={[
              { value: '', label: he.signatures.allCompanies },
              ...companyOptions,
            ]}
          />
          <HolderItemFilter
            items={items.data ?? []}
            selected={itemIds}
            match={match}
            onChange={(next, nextMatch) => {
              setItemIds(next);
              setMatch(nextMatch);
            }}
          />
        </div>
      </Panel>

      <div className={selected ? 'hidden lg:block' : ''}>
        <CompanyPrint company={company} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Panel className={selected ? 'hidden lg:block' : ''} busy={isFetching && !isLoading}>
          {isLoading ? (
            <Spinner />
          ) : (data?.rows.length ?? 0) === 0 ? (
            <EmptyState>{he.documents.none}</EmptyState>
          ) : (
            <>
              <TableScroll>
                <table className="row-hover w-full">
                  <thead>
                    <tr>
                      <Th>{he.soldiers.name}</Th>
                      <Th>{he.soldiers.company}</Th>
                      <Th numeric>{he.documents.itemCount}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.rows.map((h) => (
                      <tr
                        key={h.id}
                        onClick={() => setSelectedId(h.id)}
                        className={`cursor-pointer ${selectedId === h.id ? 'bg-field-wash' : ''}`}
                      >
                        <Td className="font-semibold">
                          {h.firstName} {h.lastName}
                          {itemIds.length > 0 && (
                            <span className="block text-micro font-normal text-field-dark">{he.signatures.filter.holds(matchingItems(h, itemIds))}</span>
                          )}
                        </Td>
                        <Td>{nameOf(h.company)}</Td>
                        <Td numeric>{h.itemCount}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
              {data && (
                <div className="border-t border-rule px-4 py-2.5 text-end text-meta text-graphite">
                  {he.signatures.soldierCount(data.total)}
                </div>
              )}
            </>
          )}
        </Panel>

        {selected ? (
          <div className="space-y-3">
            <Button variant="quiet" onClick={() => setSelectedId(null)} className="w-full lg:hidden">
              {he.documents.backToList}
            </Button>
            <SoldierDetail key={selected.id} holder={selected} canEditForm={canEditForm} isAdmin={user.role === 'admin'} />
          </div>
        ) : (
          <Panel className="hidden lg:block">
            <EmptyState>{he.documents.pickSoldier}</EmptyState>
          </Panel>
        )}
      </div>
    </div>
  );
}

function SoldierDetail({
  holder,
  canEditForm,
  isAdmin,
}: {
  holder: SignatureHolder;
  canEditForm: boolean;
  isAdmin: boolean;
}) {
  const { nameOf } = useCompanies();
  const [tab, setTab] = useUrlTab('tab', ['items', 'form'] as const, 'items');
  const [reissuing, setReissuing] = useState(false);
  const [confirmingReturnAll, setConfirmingReturnAll] = useState(false);
  const [storing, setStoring] = useState<StorableSignature | null>(null);
  // Fetched once up here, not inside the "form" tab — the "ערוך פריטים
  // וחתום מחדש" action lives on the "פריטים מוחזקים" tab (it's an action on
  // what he's holding, not on the document itself) but still needs the
  // latest form's own lines to seed the basket from.
  const { data: formsData } = useIssueFormsQuery({ soldierId: holder.id, take: 1 });
  const latestFormSummary = formsData?.rows[0];
  const { data: latestForm } = useIssueFormQuery(latestFormSummary?.id ?? '', {
    skip: !latestFormSummary,
  });

  return (
    <Panel
      title={`${holder.firstName} ${holder.lastName}`}
      action={
        <span className="flex items-center gap-2 text-meta text-graphite">
          {nameOf(holder.company)}
          {holder.personalNumber && <span className="serial">{holder.personalNumber}</span>}
        </span>
      }
    >
      {/* Always shown, not only at the moment of a return: the person at the counter should know before anything is handed back. */}
      {holder.qmKinds > 0 && (
        <p className="border-b border-brass/30 bg-brass-wash px-4 py-2.5 text-meta text-brass">{he.documents.qmOpen(holder.qmKinds)}</p>
      )}
      <div className="flex gap-1 border-b border-rule px-4 pt-2">
        <TabButton active={tab === 'items'} onClick={() => setTab('items')}>
          {he.documents.tabItems}
        </TabButton>
        <TabButton active={tab === 'form'} onClick={() => setTab('form')}>
          {he.documents.tabForm}
        </TabButton>
      </div>

      {tab === 'items' ? (
        <>
          {canEditForm && holder.signatures.length > 0 && (
            <div className="flex justify-end gap-2 border-b border-rule px-4 py-2.5">
              {holder.signatures.length > 0 && (
                <Button variant="quiet" size="sm" onClick={() => setConfirmingReturnAll(true)}>
                  {he.documents.returnAllAction}
                </Button>
              )}
              {holder.signatures.length > 0 && (
                <Button variant="quiet" size="sm" onClick={() => setReissuing(true)}>
                  {he.form1008.reissueAction}
                </Button>
              )}
            </div>
          )}
          {holder.signatures.length === 0 ? (
            <EmptyState>{he.signatures.none}</EmptyState>
          ) : (
            <ul className="divide-y divide-rule">
              {holder.signatures.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <CategoryDot category={s.item.category} />
                    <span className="font-semibold">{s.item.name}</span>
                    {s.itemInstance && <Serial value={s.itemInstance.serial} />}
                    {s.quantity > 1 && <span className="text-meta text-graphite">×{s.quantity}</span>}
                    {storedQty(s) > 0 && <Tag tone="brass">{he.ifsun.storedQty(storedQty(s))}</Tag>}
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="whitespace-nowrap text-meta text-graphite">
                      {formatDateTime(s.signedAt)}
                    </span>
                    {canEditForm && s.item.ifsunAllowed && storedQty(s) < s.quantity && (
                      <Button
                        variant="quiet"
                        size="sm"
                        onClick={() =>
                          setStoring({
                            id: s.id,
                            itemName: s.item.name,
                            quantity: s.quantity - storedQty(s),
                            serial: s.itemInstance?.serial ?? null,
                          })
                        }
                      >
                        {he.ifsun.storeAction}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <SoldierLatestForm soldierId={holder.id} canEdit={canEditForm} />
      )}

      {reissuing && (
        <ReissueDialog
          soldierId={holder.id}
          original={latestForm ?? null}
          held={holder.signatures}
          onClose={() => setReissuing(false)}
        />
      )}
      {storing && (
        <StoreDialog
          signatures={[storing]}
          soldierName={`${holder.firstName} ${holder.lastName}`}
          onClose={() => setStoring(null)}
        />
      )}
      {confirmingReturnAll && (
        <ReturnAllDialog holder={holder} isAdmin={isAdmin} onClose={() => setConfirmingReturnAll(false)} />
      )}
    </Panel>
  );
}

/**
 * Returning every open item at once — the soldier handed back the whole
 * load, not just one thing. One call that returns them all in a single
 * transaction on the server.
 */
function ReturnAllDialog({ holder, isAdmin, onClose }: { holder: SignatureHolder; isAdmin: boolean; onClose: () => void }) {
  const [returnAll, { isLoading }] = useReturnAllOfSoldierMutation();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  // Returning everything would leave him clear in the armory while אפסנאות still holds equipment on his name: the
  // server holds the last item back, so the dialog says so before it starts rather than stopping one item short.
  const heldByQm = holder.qmKinds > 0;
  const needsReason = heldByQm && isAdmin;
  const blocked = heldByQm && !isAdmin;
  // Credit takes the stored units too, but only after the operator has seen which ones: nothing leaves the shelf,
  // so no signature is asked, the same as crediting from the אפסון screen.
  const storedNames = holder.signatures.filter((s) => storedQty(s) > 0).map((s) => s.item.name);

  async function submit(): Promise<void> {
    setError(null);
    // One call, all or nothing: a failure never leaves him half-cleared.
    const result = await returnAll({
      soldierId: holder.id,
      ...(needsReason ? { qmOverrideReason: reason.trim() } : {}),
      ...(storedNames.length > 0 ? { includeStored: true } : {}),
    });
    if ('error' in result) {
      setError(apiErrorMessage(result.error) ?? he.toast.failed);
      return;
    }
    toast.success({
      title: he.documents.returnAllDone,
      detail: `${holder.firstName} ${holder.lastName}`,
    });
    onClose();
  }

  return (
    <Modal onClose={onClose} className="w-full max-w-sm">
      <div className="space-y-3 px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-oxide-wash text-oxide">
            <span className="h-2.5 w-2.5 rounded-full bg-oxide" />
          </span>
          <h2 className="text-lead font-semibold">{he.documents.returnAllTitle}</h2>
        </div>
        <p className="text-meta text-ink-soft">
          {he.documents.returnAllBody(
            `${holder.firstName} ${holder.lastName}`,
            holder.signatures.length,
          )}
        </p>
        {storedNames.length > 0 && (
          <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">
            {he.documents.returnAllStored(storedNames.join(', '))}
          </p>
        )}
        {heldByQm && <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{he.documents.qmOpen(holder.qmKinds)}</p>}
        {blocked && <p className="text-meta font-semibold text-oxide">{he.documents.qmBlockedNonAdmin}</p>}
        {needsReason && (
          <TextField
            label={he.documents.qmOverrideReason}
            value={reason}
            onChange={setReason}
            hint={he.documents.qmOverrideHint}
            required
          />
        )}
        {error && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {error}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <Button variant="danger" onClick={() => void submit()} disabled={isLoading || blocked || (needsReason && reason.trim().length < 3)}>
            {isLoading
              ? he.returnItem.submitting
              : needsReason
                ? he.documents.qmOverrideAction
                : storedNames.length > 0
                  ? he.documents.returnAllStoredAction
                  : he.documents.returnAllAction}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-t-ctl border-x border-t px-3.5 py-2 text-meta font-semibold transition-colors ${
        active
          ? 'border-rule bg-card-raised text-field-dark'
          : 'border-transparent text-graphite hover:text-ink-soft'
      }`}
    >
      {children}
    </button>
  );
}

function SoldierLatestForm({ soldierId, canEdit }: { soldierId: string; canEdit: boolean }) {
  const { data, isLoading } = useIssueFormsQuery({ soldierId, take: 1 });
  const form = data?.rows[0];

  if (isLoading) return <Spinner />;
  if (!form) return <EmptyState>{he.documents.noForms}</EmptyState>;

  return <FormDocument formId={form.id} canEdit={canEdit} />;
}

/**
 * The actual signed document — same shape as `Signed` at the end of ניפוק
 * (soldier, lines, open-in-tab export), extended with inline editing of the
 * two header fields the server allows changing after signing. Editing is
 * gated to admin/logistics; anyone else sees the fields read-only.
 */
function FormDocument({ formId, canEdit }: { formId: string; canEdit: boolean }) {
  const { nameOf } = useCompanies();
  const [editing, setEditing] = useState(false);
  const { data: full, isLoading } = useIssueFormQuery(formId);
  const [update, { isLoading: isSaving, error }] = useUpdateIssueFormMutation();
  const toast = useToast();
  const [receiptNo, setReceiptNo] = useState('');
  const [notes, setNotes] = useState('');

  if (isLoading || !full) return <Spinner />;

  function startEdit(): void {
    // Always starts blank, not pre-filled from the current value — a
    // deliberate re-entry rather than editing existing text in place.
    setReceiptNo('');
    setNotes('');
    setEditing(true);
  }

  async function submit(): Promise<void> {
    const result = await update({
      id: formId,
      receiptNo: receiptNo.trim(),
      notes: notes.trim(),
    });
    if (result.data) {
      toast.success({ title: he.toast.formUpdated });
      setEditing(false);
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <div className="space-y-4 px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{he.form1008.created(full.formNo)}</span>
        <span className="text-meta text-graphite">
          {nameOf(full.companySnapshot)} · {formatDateTime(full.signedAt)}
        </span>
      </div>

      <ul className="space-y-1 border-t border-rule pt-3">
        {full.lines.map((l) => (
          <li key={l.id} className="text-meta">
            <span className="font-semibold">{l.itemNameSnapshot}</span>
            <span className="text-graphite">
              {' · '}
              {l.quantity} {l.unitOfMeasure}
              {l.serialSnapshot ? ` · ${l.serialSnapshot}` : ''}
            </span>
          </li>
        ))}
      </ul>

      {editing ? (
        <div className="space-y-3 border-t border-rule pt-3">
          <TextField label={he.form1008.receiptNo} value={receiptNo} onChange={setReceiptNo} />
          <TextField label={he.form1008.formNotes} value={notes} onChange={setNotes} />
          {apiErrorMessage(error) && (
            <p className="text-meta text-oxide">{apiErrorMessage(error)}</p>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void submit()} disabled={isSaving}>
              {isSaving ? he.common.saving : he.common.save}
            </Button>
            <Button variant="quiet" onClick={() => setEditing(false)}>
              {he.common.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1 border-t border-rule pt-3 text-meta">
          <div>
            <span className="font-semibold text-ink-soft">{he.form1008.receiptNo}: </span>
            {full.receiptNo ?? he.common.none}
          </div>
          <div>
            <span className="font-semibold text-ink-soft">{he.form1008.formNotes}: </span>
            {full.notes ?? he.common.none}
          </div>
        </div>
      )}

      <div className="flex gap-2 border-t border-rule pt-3">
        <a
          href={`/api/issue-forms/${full.id}/print`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center rounded-ctl bg-field px-3.5 py-2 text-body font-semibold text-white transition-colors hover:bg-field-bright"
        >
          {he.form1008.openForm}
        </a>
        {!editing && canEdit && (
          <Button variant="quiet" onClick={startEdit}>
            {he.common.edit}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Changing what's actually on a signed form — a different מסד, item, or
 * quantity — is never an in-place edit; it's a brand new handover that
 * happens to start from the old one's lines. Reuses the exact same
 * BasketStep/SignStep the end of ניפוק uses, seeded with the original
 * form's lines, so adding/removing/changing items and the serial-memory
 * suggestions all work identically — then a fresh signature creates a new
 * 1008 and the server returns whatever the new lines no longer cover.
 */
function ReissueDialog({
  soldierId,
  original,
  held,
  onClose,
}: {
  soldierId: string;
  /** What he holds now, with its אפסון records: the editor warns before an edit drops stored units. */
  held: HolderSignature[];
  /** Null for a soldier whose equipment was recorded without any 1008 (an Excel import). */
  original: IssueForm | null;
  onClose: () => void;
}) {
  const { data: soldier, isLoading: soldierLoading } = useSoldierQuery(soldierId);
  const items = useItemsQuery();
  const flow = useFlowSteps<ReissueStep>('reissue', REISSUE_STEPS, 'basket', { fresh: true });
  const { step } = flow;
  // Null until edited: what is shown comes from his draft, or else from what he holds now.
  const [lines, setLines] = useState<BasketLine[] | null>(null);
  const [typedReceiptNo, setReceiptNo] = useState<string | null>(null);
  const [typedNotes, setNotes] = useState<string | null>(null);
  const scope = useDraftScope();
  const basis = soldier ? soldier.signatures.map((s) => s.id).sort().join(',') : null;
  const draft = useMemo(() => {
    if (basis === null) return null;
    const saved = readLocalDraft(reissueDraftName(soldierId), scope, reissueDraftSchema);
    return saved && saved.basis === basis ? saved : null;
  }, [basis, scope, soldierId]);
  const receiptNo = typedReceiptNo ?? draft?.receiptNo ?? original?.receiptNo ?? '';
  const notes = typedNotes ?? draft?.notes ?? '';
  const [signature, setSignature] = useState<string | null>(null);
  const [confirmingStored, setConfirmingStored] = useState(false);
  const [reissueForm, { isLoading: formLoading, error: formError }] = useReissueIssueFormMutation();
  const [reissueFirst, { isLoading: firstLoading, error: firstError }] = useReissueWithoutFormMutation();
  const isSubmitting = formLoading || firstLoading;
  const error = formError ?? firstError;
  const toast = useToast();

  const soldierSummary: SoldierSummary | null = soldier
    ? { ...soldier, openSignatureCount: soldier.signatures.length }
    : null;

  // Seeded from what he holds now, not from the old form's lines: an Excel import or a later change can have added
  // things the form never listed, and an editor that hides them cannot add to them or fix them.
  const initialLines = useMemo(() => {
    if (!items.data || !soldier) return null;
    const byId = new Map(items.data.map((i) => [i.id, i]));
    const noteOf = new Map((original?.lines ?? []).map((l) => [`${l.itemId}|${l.serialSnapshot ?? ''}`, l.lineNotes ?? '']));
    return soldier.signatures
      .map((sig) => {
        const item = byId.get(sig.item.id);
        if (!item) return null;
        const serial = sig.itemInstance?.serial ?? '';
        return newLine(item, sig.quantity, serial, noteOf.get(`${item.id}|${serial}`) ?? '');
      })
      .filter((l): l is BasketLine => l !== null);
  }, [items.data, soldier, original]);

  useEffect(() => {
    if (basis === null || (lines === null && typedReceiptNo === null && typedNotes === null)) return;
    const kept = lines ?? draft?.lines ?? initialLines;
    if (kept) writeLocalDraft(reissueDraftName(soldierId), scope, { basis, lines: kept, receiptNo, notes });
    // Only an edit writes: opening the dialog and looking is not unsaved work.
  }, [lines, typedReceiptNo, typedNotes]);

  if (soldierLoading || !soldierSummary || !initialLines) {
    return (
      <Modal onClose={onClose}>
        <div className="p-8">
          <Spinner />
        </div>
      </Modal>
    );
  }

  const basketLines = lines ?? draft?.lines ?? initialLines;

  // A stored item the basket no longer carries (or carries fewer of) is credited with the rest, after a confirmation.
  const droppedStored = storedAtRisk(held, basketLines);

  async function submit(confirmed = false): Promise<void> {
    if (!soldierSummary || !signature || basketLines.length === 0) return;
    if (droppedStored.length > 0 && !confirmed) {
      setConfirmingStored(true);
      return;
    }
    setConfirmingStored(false);
    const body = {
      ...(droppedStored.length > 0 ? { creditStored: true } : {}),
      soldierId: soldierSummary.id,
      signatureImage: signature,
      ...(receiptNo.trim() ? { receiptNo: receiptNo.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      lines: basketLines.map((l) => ({
        itemId: l.item.id,
        quantity: l.quantity,
        ...(l.serial.trim() ? { serial: l.serial.trim() } : {}),
        ...(l.lineNotes.trim() ? { lineNotes: l.lineNotes.trim() } : {}),
      })),
    };
    const result = original ? await reissueForm({ id: original.id, ...body }) : await reissueFirst(body);
    if (result.data) {
      clearLocalDraft(reissueDraftName(soldierId), scope);
      toast.success({
        title: he.form1008.reissued,
        detail: `${he.form1008.created(result.data.formNo)} · ${soldierSummary.firstName} ${soldierSummary.lastName}`,
      });
      onClose();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Modal onClose={onClose} className="w-full max-w-2xl">
      <div className="scroll-slim max-h-[85vh] overflow-y-auto">
        <header className="flex items-center justify-between rounded-t-panel border-b border-rule bg-card px-4 py-3">
          <h2 className="text-lead font-semibold">{original ? he.form1008.reissueTitle(original.formNo) : he.form1008.reissueTitleNoForm}</h2>
          <button onClick={onClose} className="text-meta font-semibold text-graphite hover:text-ink">
            {he.common.close}
          </button>
        </header>
        <div className="px-4 py-4">
          {step === 'basket' ? (
            <BasketStep
              soldier={soldierSummary}
              lines={basketLines}
              onChange={setLines}
              onBack={onClose}
              onContinue={() => flow.go('sign')}
            />
          ) : (
            <SignStep
              soldier={soldierSummary}
              lines={basketLines}
              receiptNo={receiptNo}
              onReceiptNo={setReceiptNo}
              notes={notes}
              onNotes={setNotes}
              signature={signature}
              onSignature={setSignature}
              onBack={() => flow.back('basket')}
              onSubmit={() => void submit()}
              isSubmitting={isSubmitting}
              error={apiErrorMessage(error)}
            />
          )}
        </div>
      </div>
      {confirmingStored && (
        <Modal onClose={() => setConfirmingStored(false)} className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold">{he.documents.editStoredTitle}</h2>
            <p className="text-meta text-ink-soft">{he.documents.editStoredBody(droppedStored.join(', '))}</p>
            <div className="flex gap-2 pt-1">
              <Button variant="danger" onClick={() => void submit(true)} disabled={isSubmitting}>
                {he.documents.editStoredAction}
              </Button>
              <Button variant="quiet" onClick={() => setConfirmingStored(false)} disabled={isSubmitting}>
                {he.common.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

