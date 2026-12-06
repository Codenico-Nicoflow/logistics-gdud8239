import { useState } from 'react';
import {
  useDeleteSoldierMutation,
  useSetSoldierEnlistedMutation,
  useSoldiersQuery,
  useUpdateSoldierMutation,
  useSoldierErasePreviewQuery,
  useEraseSoldierMutation,
} from '../../lib/api';
import {
  apiErrorMessage,
  Button,
  EmptyState,
  Modal,
  Panel,
  SearchField,
  Select,
  SortableTh,
  Spinner,
  TableScroll,
  Tag,
  Td,
  Th,
  TextField,
  Checkbox,
} from '../../components/ui';
import { AddSoldierDialog } from './AddSoldierDialog';
import { EnlistAll } from './EnlistAll';
import { ReceiptNoField } from './ReceiptNoField';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { type AuthUser, type Company, type SoldierSummary } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';
import { canUseDomain } from '../../lib/domainAccess';

const PAGE_SIZE = 50;

/**
 * The battalion roster.
 *
 * ניפוק can only search, which is right mid-issue but wrong when the question
 * is "who do we have" or "whose details are missing". Incomplete records are
 * the reason this needs to be browsable: the Excel arrived with soldiers
 * lacking a מ.א. or a phone, and they are invisible until someone goes looking.
 */
export function SoldiersPage({ user }: { user: AuthUser }) {
  const { nameOf, options: companyOptions } = useCompanies();
  const [q, setQ] = useState('');
  // A user scoped to one company (סגן מפקד פלוגה) only ever sees that company; the server
  // enforces it, the UI just does not offer a filter that cannot widen anything.
  const scope = user.companyScope;
  const [company, setCompany] = useState<Company | ''>(scope ?? '');
  const [holding, setHolding] = useState<'' | 'with' | 'without'>('');
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [attachedOnly, setAttachedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [sort, setSort] = useState<'name' | 'company'>('name');
  const [take, setTake] = useState(PAGE_SIZE);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SoldierSummary | null>(null);
  const [confirmingEnlist, setConfirmingEnlist] = useState<SoldierSummary | null>(null);
  const [deleting, setDeleting] = useState<SoldierSummary | null>(null);
  const [setEnlisted, { isLoading: isTogglingEnlisted }] = useSetSoldierEnlistedMutation();
  const [deleteSoldier, { isLoading: isDeleting }] = useDeleteSoldierMutation();
  const toast = useToast();

  // Server is the real gate (`soldiers` WRITE); this only decides which
  // controls render. SAMGAD/COMPANY_CMDR can see the roster — their job is
  // picking soldiers' companies for allocation planning — but never touch a
  // soldier record itself: no add/edit, no enlistment toggle, no delete.
  const canEditSoldier = user.role === 'admin' || user.role === 'logistics' || user.role === 'SHLISHUT';
  // What a soldier holds and whether he is מחויל are armory facts; a user who works only in אפסנאות is not shown them.
  const inArmory = canUseDomain(user, 'armory');
  // Logistics enlists a soldier one at a time (it is part of working the armory); only the admin does everyone at once.
  const canEditEnlistment = user.role === 'admin' || user.role === 'SHLISHUT' || user.role === 'logistics';
  // A company-scoped user maintains his own soldiers' details but neither adds nor deletes
  // soldiers; the server refuses it too.
  const canAdd = canEditSoldier && !scope;
  const canDelete = (user.role === 'admin' || user.role === 'SHLISHUT') && !scope;

  const { data, isLoading, isFetching } = useSoldiersQuery({
    ...(q ? { q } : {}),
    ...(company ? { company } : {}),
    ...(holding ? { holding } : {}),
    ...(incompleteOnly ? { incompleteOnly: true } : {}),
    ...(attachedOnly ? { attachedOnly: true } : {}),
    ...(showInactive ? { includeInactive: true } : {}),
    sort,
    take,
  });

  const rows = data?.rows ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-bold">{he.soldiers.title}</h1>
          <p className="mt-1 text-ink-soft">{he.soldiers.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user.role === 'admin' && !scope && <EnlistAll />}
          {canAdd && <Button onClick={() => setAdding(true)}>{he.soldiers.add}</Button>}
        </div>
      </div>

      {scope && (
        <div className="flex items-center gap-4 rounded-panel border border-field/30 bg-field-wash px-4 py-3.5">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-field text-title font-bold text-white"
          >
            {nameOf(scope)}
          </span>
          <div className="min-w-0">
            <p className="text-lead font-semibold text-field-dark">{he.soldiers.scopeTitle(nameOf(scope))}</p>
            <p className="text-meta text-ink-soft">
              {he.soldiers.scopeHint}
              {data && ` · ${he.soldiers.scopeCount(data.total)}`}
            </p>
          </div>
        </div>
      )}

      <Panel>
        <div className="grid grid-cols-2 gap-3 px-4 py-4 lg:grid-cols-4">
          <SearchField
            value={q}
            onSearch={setQ}
            placeholder={he.soldiers.search}
            className="col-span-2"
          />
          {!scope && (
            <Select
              value={company}
              onChange={setCompany}
              options={[
                { value: '', label: he.soldiers.allCompanies },
                ...companyOptions,
              ]}
            />
          )}
          {/* Table headers sort on a desktop; on a phone there are none, so the same choice is offered here. */}
          <Select
            className="col-span-2 sm:hidden"
            value={sort}
            onChange={(v) => setSort(v === 'company' ? 'company' : 'name')}
            options={[
              { value: 'name', label: he.soldiers.sortByName },
              { value: 'company', label: he.soldiers.sortByCompany },
            ]}
          />
          {/* One control rather than two checkboxes: holding something and
              holding nothing are opposites, and a pair of flags would let
              them be ticked together to mean nothing. */}
          {inArmory && (
            <Select
              value={holding}
              onChange={setHolding}
              options={[
                { value: '', label: he.soldiers.anyHolding },
                { value: 'with', label: he.soldiers.withItemsOnly },
                { value: 'without', label: he.soldiers.withoutItemsOnly },
              ]}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-4 py-2.5">
          <div className="flex flex-wrap gap-4">
            <Checkbox checked={incompleteOnly} onChange={setIncompleteOnly} label={he.soldiers.incompleteFilter} />
            <Checkbox checked={attachedOnly} onChange={setAttachedOnly} label={he.soldiers.attachedFilter} />
            <Checkbox checked={showInactive} onChange={setShowInactive} label={he.soldiers.showInactive} />
          </div>
          {data && (
            <span className="text-meta text-graphite">
              {he.soldiers.count(rows.length, data.total)}
            </span>
          )}
        </div>
      </Panel>

      <Panel busy={isFetching && !isLoading}>
        {isLoading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{he.soldiers.none}</EmptyState>
        ) : (
          <>
            {/* Phone: a card per soldier. Seven columns cannot fit a phone, and a table cut off inside its
                card hides the very columns (מחויל, actions) people came to use. */}
            <ul className="divide-y divide-rule sm:hidden">
              {rows.map((s) => (
                <li key={s.id} className={`space-y-2 px-4 py-3 ${s.isActive ? '' : 'opacity-50'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-body font-semibold">
                        {s.firstName} {s.lastName}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {!s.isActive && <Tag>{he.soldiers.inactive}</Tag>}
                        {s.isAttached && <Tag tone="brass">{he.soldiers.attached}</Tag>}
                      </div>
                    </div>
                    <Tag tone="neutral">{nameOf(s.company)}</Tag>
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-meta">
                    <dt className="text-graphite">{he.soldiers.personalNumber}</dt>
                    <dd className={s.personalNumber ? 'serial' : 'font-semibold text-oxide'}>
                      {s.personalNumber ?? he.soldiers.missing}
                    </dd>
                    <dt className="text-graphite">{he.soldiers.receiptNo}</dt>
                    <dd className={s.receiptNo ? 'serial' : 'text-graphite'}>{s.receiptNo ?? '—'}</dd>
                    <dt className="text-graphite">{he.soldiers.phone}</dt>
                    <dd className={s.phone ? 'serial' : 'font-semibold text-oxide'}>
                      {s.phone ? (
                        <a href={`tel:${s.phone}`} className="inline-flex min-h-11 items-center text-field-dark underline-offset-2">
                          {s.phone}
                        </a>
                      ) : (
                        he.soldiers.missing
                      )}
                    </dd>
                  </dl>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <EnlistedCell
                      soldier={s}
                      canEdit={canEditEnlistment}
                      onRequestToggle={() => setConfirmingEnlist(s)}
                    />
                    <div className="flex gap-2">
                      {canEditSoldier && (
                        <Button variant="quiet" size="sm" onClick={() => setEditing(s)}>
                          {he.soldiers.edit}
                        </Button>
                      )}
                      {canDelete && (
                        <Button variant="quiet" size="sm" onClick={() => setDeleting(s)} className="text-oxide">
                          {he.soldiers.delete}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden sm:block">
            <TableScroll>
              <table className="row-hover w-full">
                <colgroup>
                  <col className="w-[30%]" />
                </colgroup>
                <thead>
                  <tr>
                    <SortableTh active={sort === 'name'} onClick={() => setSort('name')}>
                      {he.soldiers.name}
                    </SortableTh>
                    <Th>{he.soldiers.personalNumber}</Th>
                    <Th>{he.soldiers.phone}</Th>
                    <Th>{he.soldiers.receiptNo}</Th>
                    <SortableTh active={sort === 'company'} onClick={() => setSort('company')}>
                      {he.soldiers.company}
                    </SortableTh>
                    <Th>{he.soldiers.enlisted}</Th>
                    <Th>{he.soldiers.attached}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} className={s.isActive ? undefined : 'opacity-50'}>
                      <Td className="font-semibold">
                        {s.firstName} {s.lastName}
                        {!s.isActive && (
                          <Tag>
                            <span className="mx-1">{he.soldiers.inactive}</span>
                          </Tag>
                        )}
                      </Td>
                      <Missing value={s.personalNumber} mono />
                      <Missing value={s.phone} mono />
                      <Td className="serial">{s.receiptNo ?? <span className="text-graphite">—</span>}</Td>
                      <Td>{nameOf(s.company)}</Td>
                      <Td>
                        <EnlistedCell
                          soldier={s}
                          canEdit={canEditEnlistment}
                          onRequestToggle={() => setConfirmingEnlist(s)}
                        />
                      </Td>
                      <Td>
                        {s.isAttached ? (
                          <Tag tone="brass">{he.soldiers.attached}</Tag>
                        ) : (
                          <span className="text-graphite">—</span>
                        )}
                      </Td>
                      <Td>
                        <span className="flex items-center gap-3">
                          {canEditSoldier && (
                            <button
                              onClick={() => setEditing(s)}
                              className="text-meta font-semibold text-field-dark hover:underline"
                            >
                              {he.soldiers.edit}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => setDeleting(s)}
                              className="text-meta font-semibold text-oxide hover:underline"
                            >
                              {he.soldiers.delete}
                            </button>
                          )}
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            </div>
            {data && data.rows.length < data.total && (
              <div className="border-t border-rule px-4 py-3 text-center">
                <Button
                  variant="quiet"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => setTake((t) => t + PAGE_SIZE)}
                >
                  {isFetching ? he.common.loading : he.common.loadMore}
                </Button>
              </div>
            )}
          </>
        )}
      </Panel>

      {adding && (
        <AddSoldierDialog onClose={() => setAdding(false)} onCreated={() => setAdding(false)} />
      )}
      {editing && (
        <EditSoldierDialog soldier={editing} lockedCompany={scope ?? undefined} onClose={() => setEditing(null)} />
      )}
      {confirmingEnlist && (
        <ConfirmEnlistDialog
          soldier={confirmingEnlist}
          isLoading={isTogglingEnlisted}
          onCancel={() => setConfirmingEnlist(null)}
          onConfirm={async () => {
            const next = !confirmingEnlist.isEnlisted;
            const result = await setEnlisted({ id: confirmingEnlist.id, enlisted: next });
            if ('data' in result) {
              toast.success({
                title: next ? he.soldiers.enlistedToastOn : he.soldiers.enlistedToastOff,
                detail: `${confirmingEnlist.firstName} ${confirmingEnlist.lastName}`,
              });
            } else if ('error' in result) {
              toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
            }
            setConfirmingEnlist(null);
          }}
        />
      )}
      {deleting && user.role === 'admin' && <EraseSoldierDialog soldier={deleting} onClose={() => setDeleting(null)} />}
      {deleting && user.role !== 'admin' && (
        <ConfirmDeleteDialog
          soldier={deleting}
          isLoading={isDeleting}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            const result = await deleteSoldier(deleting.id);
            if ('data' in result) {
              toast.success({
                title: he.soldiers.deletedToast,
                detail: `${deleting.firstName} ${deleting.lastName}`,
              });
            } else if ('error' in result) {
              toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
            }
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * A cell whose emptiness is worth seeing.
 *
 * A blank reads as "nothing to record here"; these fields are always meant to
 * have a value, so an absent one is named and coloured as the gap it is.
 */
function Missing({ value, mono = false }: { value: string | null; mono?: boolean }) {
  if (!value) {
    return (
      <Td>
        <span className="text-meta font-semibold text-oxide">{he.soldiers.missing}</span>
      </Td>
    );
  }
  return <Td className={mono ? 'tabular-nums text-ink-soft' : undefined}>{value}</Td>;
}

/**
 * מחויל status for the currently active תקופת שרות. `null` means there is no
 * active period at all, in which case the question doesn't apply yet.
 *
 * Styled as a switch rather than a bordered button: the dot and its position
 * read as on/off at a glance, which a label-only button didn't give you —
 * and clicking it only opens the confirmation, never flips state directly.
 */
function EnlistedCell({
  soldier,
  canEdit,
  onRequestToggle,
}: {
  soldier: SoldierSummary;
  canEdit: boolean;
  onRequestToggle: () => void;
}) {
  if (soldier.isEnlisted === null) {
    return <span className="text-meta text-graphite">{he.soldiers.noActivePeriod}</span>;
  }

  const on = soldier.isEnlisted;

  if (!canEdit) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-meta font-semibold ${
          on ? 'text-field-dark' : 'text-graphite'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${on ? 'bg-field' : 'bg-rule-strong'}`} />
        {on ? he.soldiers.enlistedYes : he.soldiers.enlistedNo}
      </span>
    );
  }

  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={onRequestToggle}
      className={`group inline-flex h-9 items-center gap-2 rounded-full border px-1 pe-3 text-meta font-semibold transition-colors ${
        on
          ? 'border-field bg-field-wash text-field-dark hover:bg-field/15'
          : 'border-rule-strong bg-card text-ink-soft hover:border-ink-soft'
      }`}
    >
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
          on ? 'bg-field text-white' : 'bg-card-raised text-graphite'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${on ? 'bg-white' : 'bg-graphite'}`} />
      </span>
      {on ? he.soldiers.enlistedYes : he.soldiers.enlistedNo}
    </button>
  );
}

function ConfirmEnlistDialog({
  soldier,
  isLoading,
  onConfirm,
  onCancel,
}: {
  soldier: SoldierSummary;
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const next = !soldier.isEnlisted;
  const name = `${soldier.firstName} ${soldier.lastName}`;

  return (
    <Modal onClose={onCancel} role="alertdialog" className="w-full max-w-sm">
        <div className="space-y-3 px-5 py-5">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                next ? 'bg-field-wash text-field-dark' : 'bg-oxide-wash text-oxide'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${next ? 'bg-field' : 'bg-oxide'}`} />
            </span>
            <h2 className="text-lead font-semibold">
              {next ? he.soldiers.confirmEnlistTitle(name) : he.soldiers.confirmUnenlistTitle(name)}
            </h2>
          </div>
          <p className="text-meta text-ink-soft">
            {next ? he.soldiers.confirmEnlistBody : he.soldiers.confirmUnenlistBody}
          </p>
          <div className="flex gap-2 pt-1">
            <Button onClick={onConfirm} disabled={isLoading}>
              {next ? he.soldiers.confirmEnlistAction : he.soldiers.confirmUnenlistAction}
            </Button>
            <Button variant="quiet" onClick={onCancel} disabled={isLoading}>
              {he.common.cancel}
            </Button>
          </div>
        </div>
    </Modal>
  );
}

/**
 * The admin's delete: shows what the soldier's history holds and, when there is any, asks for the phrase typed out
 * before it erases it. A soldier with no history is a plain confirm. Refused while he still holds equipment.
 */
export function EraseSoldierDialog({ soldier, onClose }: { soldier: SoldierSummary; onClose: () => void }) {
  const preview = useSoldierErasePreviewQuery(soldier.id);
  const [erase, { isLoading, error }] = useEraseSoldierMutation();
  const [typed, setTyped] = useState('');
  const toast = useToast();
  const t = he.soldiers.erase;
  const name = `${soldier.firstName} ${soldier.lastName}`;
  const c = preview.data?.counts;
  const lines = c
    ? [
        c.forms > 0 && t.forms(c.forms),
        c.movements > 0 && t.movements(c.movements),
        c.signatures > 0 && t.signatures(c.signatures),
        c.stored > 0 && t.stored(c.stored),
        (c.qmForms > 0 || c.qmMovements > 0) && t.qm(c.qmForms, c.qmMovements),
      ].filter((l): l is string => typeof l === 'string')
    : [];
  const blocked = preview.data?.holdsEquipment ?? false;
  const ready = !!preview.data && !blocked && (lines.length === 0 || typed.trim() === t.phrase);

  async function submit(): Promise<void> {
    const result = await erase({ id: soldier.id, confirm: t.phrase });
    if ('data' in result) {
      toast.success({ title: t.done, detail: name });
      onClose();
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Modal onClose={onClose} role="alertdialog" className="w-full max-w-md">
      <div className="space-y-3 px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-oxide-wash text-oxide">
            <span className="h-2.5 w-2.5 rounded-full bg-oxide" />
          </span>
          <h2 className="text-lead font-semibold">{he.soldiers.confirmDeleteTitle(name)}</h2>
        </div>
        {preview.isLoading || !preview.data ? (
          <p className="text-meta text-ink-soft">{t.preview}</p>
        ) : blocked ? (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {t.holds(name)}
          </p>
        ) : lines.length === 0 ? (
          <p className="text-meta text-ink-soft">{he.soldiers.confirmDeleteBody}</p>
        ) : (
          <>
            <p className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta font-semibold text-oxide">{t.body(name)}</p>
            <div className="text-meta text-ink-soft">
              <p className="font-semibold text-ink">{t.willGo}</p>
              <ul className="mt-1 list-disc ps-5">
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
            <TextField label={t.typeIt(t.phrase)} value={typed} onChange={setTyped} />
          </>
        )}
        {apiErrorMessage(error) && (
          <p role="alert" className="text-meta text-oxide">
            {apiErrorMessage(error)}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <Button variant="danger" onClick={() => void submit()} disabled={!ready || isLoading}>
            {lines.length === 0 ? he.soldiers.confirmDeleteAction : t.action}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Deleting is a real DB delete, not another isActive flag — the server
 * refuses it with a 409 if the soldier has any signature/movement history,
 * so this dialog can't accidentally erase audit trail; it can only remove a
 * record that was never real to begin with.
 */
function ConfirmDeleteDialog({
  soldier,
  isLoading,
  onConfirm,
  onCancel,
}: {
  soldier: SoldierSummary;
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const name = `${soldier.firstName} ${soldier.lastName}`;

  return (
    <Modal onClose={onCancel} role="alertdialog" className="w-full max-w-sm">
        <div className="space-y-3 px-5 py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-oxide-wash text-oxide">
              <span className="h-2.5 w-2.5 rounded-full bg-oxide" />
            </span>
            <h2 className="text-lead font-semibold">{he.soldiers.confirmDeleteTitle(name)}</h2>
          </div>
          <p className="text-meta text-ink-soft">{he.soldiers.confirmDeleteBody}</p>
          <div className="flex gap-2 pt-1">
            <Button variant="danger" onClick={onConfirm} disabled={isLoading}>
              {he.soldiers.confirmDeleteAction}
            </Button>
            <Button variant="quiet" onClick={onCancel} disabled={isLoading}>
              {he.common.cancel}
            </Button>
          </div>
        </div>
    </Modal>
  );
}

function EditSoldierDialog({
  soldier,
  lockedCompany,
  onClose,
}: {
  soldier: SoldierSummary;
  lockedCompany?: Company;
  onClose: () => void;
}) {
  const { options: companyOptions } = useCompanies();
  const [firstName, setFirstName] = useState(soldier.firstName);
  const [lastName, setLastName] = useState(soldier.lastName);
  const [personalNumber, setPersonalNumber] = useState(soldier.personalNumber ?? '');
  const [phone, setPhone] = useState(soldier.phone ?? '');
  const [receiptNo, setReceiptNo] = useState(soldier.receiptNo ?? '');
  const [company, setCompany] = useState<Company>(soldier.company);
  const [isAttached, setIsAttached] = useState(soldier.isAttached);
  const [deactivated, setDeactivated] = useState(!soldier.isActive);
  const [update, { isLoading, error }] = useUpdateSoldierMutation();
  const toast = useToast();

  async function submit(): Promise<void> {
    const result = await update({
      id: soldier.id,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      company,
      isAttached,
      // Only a change is sent, so editing an already-inactive soldier does not re-run the holds-equipment check.
      ...(deactivated === soldier.isActive ? { isActive: !deactivated } : {}),
      // Always sent: an empty box clears the number, unlike the optional fields above.
      receiptNo: receiptNo.trim(),
      ...(personalNumber.trim() ? { personalNumber: personalNumber.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
    });
    if ('data' in result && result.data) {
      toast.success({
        title: he.toast.soldierUpdated,
        detail: `${firstName.trim()} ${lastName.trim()}`,
      });
      onClose();
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  const message = apiErrorMessage(error);

  return (
    <Modal onClose={onClose}>
        <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
          <h2 className="text-lead font-semibold">
            {he.soldiers.editTitle(`${soldier.firstName} ${soldier.lastName}`)}
          </h2>
        </header>
        <div className="space-y-3 px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={he.issue.firstName}
              value={firstName}
              onChange={setFirstName}
              autoFocus
              required
            />
            <TextField label={he.issue.lastName} value={lastName} onChange={setLastName} required />
          </div>
          <Select
            label={he.soldiers.company}
            value={company}
            disabled={lockedCompany !== undefined}
            onChange={(v) => v && setCompany(v as Company)}
            options={companyOptions}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={he.soldiers.personalNumber}
              value={personalNumber}
              onChange={setPersonalNumber}
            />
            <TextField label={he.soldiers.phone} value={phone} onChange={setPhone} />
          </div>
          <ReceiptNoField company={company} value={receiptNo} onChange={setReceiptNo} />
          <Checkbox checked={isAttached} onChange={setIsAttached} label={he.soldiers.attachedHint} />
          <Checkbox checked={deactivated} onChange={setDeactivated} label={he.soldiers.deactivate} />
          <p className="text-micro text-graphite">{he.soldiers.deactivateHint}</p>

          {message && (
            <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
              {message}
            </p>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void submit()} disabled={isLoading}>
              {he.common.save}
            </Button>
            <Button variant="quiet" onClick={onClose}>
              {he.common.cancel}
            </Button>
          </div>
        </div>
    </Modal>
  );
}
