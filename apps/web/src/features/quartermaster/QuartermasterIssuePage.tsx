import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { useLocation } from 'react-router-dom';
import {
  useCreateQmFormMutation,
  useQmFormsQuery,
  useQmItemsQuery,
  useQmSoldierStateQuery,
} from '../../lib/api';
import { apiErrorMessage, Button, formatDateTime, Panel, Spinner, Tag, TextField } from '../../components/ui';
import { SignaturePad } from '../../components/SignaturePad';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmForm, QmFormKind, QmItem, QmSoldierState, SoldierSummary } from '../../lib/types';
import { useFlowSteps } from '../../lib/useFlowSteps';
import { clearLocalDraft, readLocalDraft, useDraftScope, writeLocalDraft } from '../../lib/localDraft';
import { SoldierSearch } from '../issue/SoldierSearch';
import { useCompanies } from '../companies/useCompanies';
import { ChangeSummary, QmBasketEditor } from './QmBasketEditor';
import { overBooks, basketFrom, changesOf, kindOf, notesChanged, type QmBasketLine } from './qmBasket';

const t = he.quartermaster;

type Step = 'soldier' | 'items' | 'sign' | 'done';
const STEPS: readonly Step[] = ['soldier', 'items', 'sign', 'done'];

/**
 * His unsigned list, kept on the device per soldier so leaving the screen never costs it. Tied to the form it was
 * edited from: once another form is signed for him, the list he holds has changed and an old draft would undo it.
 */
const itemShape = z.custom<QmItem>(
  (v) => typeof v === 'object' && v !== null && 'id' in v && typeof v.id === 'string' && 'name' in v && typeof v.name === 'string',
);
const draftSchema = z.object({
  basis: z.string(),
  lines: z.array(z.object({ item: itemShape, quantity: z.number(), lineNotes: z.string() })),
  receiptNo: z.string(),
  notes: z.string(),
});
const draftName = (soldierId: string): string => `qm-issue:${soldierId}`;

/** Who is being worked on: all the screen itself needs, so another screen can hand a soldier over by id and name. */
export type PickedSoldier = Pick<SoldierSummary, 'id' | 'firstName' | 'lastName'>;
/** What a link from the grid or the רס"פים carries, so the soldier is already chosen when this screen opens. */
export type IssueLocationState = { qmSoldier: PickedSoldier };

function handedOver(state: unknown): PickedSoldier | null {
  if (typeof state !== 'object' || state === null || !('qmSoldier' in state)) return null;
  const s = state.qmSoldier;
  if (typeof s !== 'object' || s === null) return null;
  return 'id' in s && 'firstName' in s && 'lastName' in s && typeof s.id === 'string' && typeof s.firstName === 'string' && typeof s.lastName === 'string'
    ? { id: s.id, firstName: s.firstName, lastName: s.lastName }
    : null;
}

/**
 * אפסנאות's ניפוק and החזרה, which are one screen because they are one action: the soldier signs the whole list of
 * what he holds. Pick him, edit the list (it starts as what he holds today), sign. Taking every line off the list
 * is a return. Each signed form replaces the one before it.
 */
export function QuartermasterIssuePage() {
  // A soldier handed over by the grid or the רס"פים skips the search; read once, so later navigation inside the page is its own.
  const location = useLocation();
  const [handover] = useState(() => handedOver(location.state));
  const flow = useFlowSteps<Step>('qm-issue', STEPS, handover ? 'items' : 'soldier');
  const { step } = flow;
  const [soldier, setSoldier] = useState<PickedSoldier | null>(handover);
  const [form, setForm] = useState<QmForm | null>(null);

  // Steps move with the system back as well as the buttons, so the screen squares itself with whatever step it lands
  // on: back to the search lets go of the soldier, and a step that needs a soldier or a signed form it no longer has
  // (after a reload, or forward into a finished run) starts over.
  useEffect(() => {
    if (step === 'soldier' && soldier) setSoldier(null);
    if ((step === 'items' || step === 'sign') && !soldier) flow.restart();
    if (step === 'done' && !form) flow.restart();
    // Only a change of step: the flow's handlers are rebuilt on every render.
  }, [step]);

  const reset = (): void => {
    flow.restart();
    setSoldier(null);
    setForm(null);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.issue.title}</h1>
        <p className="mt-1 text-ink-soft">{t.issue.subtitle}</p>
      </div>

      {step !== 'done' && <Trail step={step} soldier={soldier} />}

      {step === 'soldier' && (
        <SoldierSearch
          world="quartermaster"
          onPick={(s) => {
            setSoldier(s);
            flow.go('items');
          }}
        />
      )}

      {step !== 'soldier' && soldier && step !== 'done' && (
        // Re-keyed on the soldier: his list is read afresh, and the previous soldier's never carries over.
        <Editing
          key={soldier.id}
          soldierId={soldier.id}
          step={step}
          onSign={() => flow.go('sign')}
          onBackToItems={() => flow.back('items')}
          onChangeSoldier={() => {
            setSoldier(null);
            flow.go('soldier');
          }}
          onSigned={(f) => {
            setForm(f);
            flow.finish('done');
          }}
        />
      )}

      {step === 'done' && form && <Signed form={form} onNew={reset} />}
    </div>
  );
}

function Trail({ step, soldier }: { step: Step; soldier: PickedSoldier | null }) {
  const steps: { key: Step; label: string; value: string | null }[] = [
    { key: 'soldier', label: t.issue.stepSoldier, value: soldier ? `${soldier.firstName} ${soldier.lastName}` : null },
    { key: 'items', label: t.issue.stepItems, value: null },
    { key: 'sign', label: t.issue.stepSign, value: null },
  ];
  const active = steps.findIndex((s) => s.key === step);
  return (
    <ol className="flex gap-2">
      {steps.map((s, i) => (
        <li key={s.key} className="min-w-0 flex-1">
          <div className={`border-t-2 pt-2 transition-colors duration-300 ${i <= active ? 'border-field' : 'border-rule'}`}>
            <div className={`text-meta ${i <= active ? 'text-field-dark' : 'text-graphite'}`}>
              {i + 1}. {s.label}
            </div>
            {s.value && <div className="truncate text-meta font-semibold">{s.value}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Everything after the soldier is chosen. Loads his state and the catalog once and keeps the edited list here. */
function Editing({
  soldierId,
  step,
  onSign,
  onBackToItems,
  onChangeSoldier,
  onSigned,
}: {
  soldierId: string;
  step: 'items' | 'sign';
  onSign: () => void;
  onBackToItems: () => void;
  onChangeSoldier: () => void;
  onSigned: (form: QmForm) => void;
}) {
  const state = useQmSoldierStateQuery(soldierId);
  // Inactive items are needed to show what he still holds of one; the picker filters them out itself.
  const items = useQmItemsQuery({ includeInactive: true });
  if (state.isLoading || items.isLoading) return <Spinner />;
  if (!state.data || !items.data) return null;
  return (
    <Basket
      state={state.data}
      items={items.data}
      step={step}
      onSign={onSign}
      onBackToItems={onBackToItems}
      onChangeSoldier={onChangeSoldier}
      onSigned={onSigned}
    />
  );
}

function Basket({
  state,
  items,
  step,
  onSign,
  onBackToItems,
  onChangeSoldier,
  onSigned,
}: {
  state: QmSoldierState;
  items: Parameters<typeof basketFrom>[1];
  step: 'items' | 'sign';
  onSign: () => void;
  onBackToItems: () => void;
  onChangeSoldier: () => void;
  onSigned: (form: QmForm) => void;
}) {
  const { holdings } = state;
  const scope = useDraftScope();
  const basis = state.latestForm?.id ?? 'none';
  const [draft] = useState(() => {
    const saved = readLocalDraft(draftName(state.soldier.id), scope, draftSchema);
    return saved && saved.basis === basis ? saved : null;
  });
  const [lines, setLines] = useState<QmBasketLine[]>(() => draft?.lines ?? basketFrom(holdings, items));
  const [receiptNo, setReceiptNo] = useState(draft?.receiptNo ?? state.suggestedReceiptNo ?? '');
  const [notes, setNotes] = useState(draft?.notes ?? '');
  const [signature, setSignature] = useState<string | null>(null);
  const [create, { isLoading, error }] = useCreateQmFormMutation();
  const toast = useToast();

  const changes = useMemo(() => changesOf(holdings, lines), [holdings, lines]);
  const edited = changes.length > 0 || notesChanged(holdings, lines);
  const kind = kindOf(holdings, lines);
  // Taking equipment back is just done, as in the armory; only handing more over is signed for.
  const handsOver = changes.some((c) => c.after > c.before);
  // A first form with nothing on it has nothing to sign.
  const nothingToSign = lines.length === 0 && holdings.length === 0;
  // Handing equipment over needs an active soldier who is מחויל, like a weapon in the armory; taking it back never does.
  const cannotHandOver = !state.soldier.isActive || state.enlistment !== 'enlisted';
  // The books can be behind what is really out: going past them is allowed, and raises the stock when it is signed.
  const heldMap = useMemo(() => new Map(holdings.map((h) => [h.itemId, h.quantity])), [holdings]);
  const anyOverBooks = lines.some((l) => overBooks(l, heldMap) > 0);
  const readOnly = cannotHandOver && changes.some((c) => c.after > c.before);

  useEffect(() => {
    const name = draftName(state.soldier.id);
    const typed = edited || notes.trim() !== '' || receiptNo !== (state.suggestedReceiptNo ?? '');
    if (typed) writeLocalDraft(name, scope, { basis, lines, receiptNo, notes });
    else clearLocalDraft(name, scope);
  }, [lines, receiptNo, notes, edited, basis, scope, state.soldier.id, state.suggestedReceiptNo]);

  async function submit(): Promise<void> {
    if (handsOver && !signature) return;
    const result = await create({
      soldierId: state.soldier.id,
      ...(handsOver && signature ? { signatureImage: signature } : {}),
      ...(receiptNo.trim() ? { receiptNo: receiptNo.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(anyOverBooks ? { raiseStock: true } : {}),
      lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, ...(l.lineNotes.trim() ? { lineNotes: l.lineNotes.trim() } : {}) })),
    });
    if (result.data) {
      clearLocalDraft(draftName(state.soldier.id), scope);
      toast.success({ title: handsOver ? t.issue.done.signed : t.issue.credited, detail: `${t.issue.done.title(result.data.formNo)} · ${state.soldier.firstName} ${state.soldier.lastName}` });
      onSigned(result.data);
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <div className="space-y-5">
      <SoldierCard state={state} onChangeSoldier={onChangeSoldier} />

      {step === 'items' && (
        <>
          <QmBasketEditor holdings={holdings} items={items} lines={lines} onChange={setLines} />
          {!state.soldier.isActive && <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{t.issue.inactiveSoldier}</p>}
          {anyOverBooks && <p role="status" className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{t.issue.overBooksNotice}</p>}
          {state.soldier.isActive && state.enlistment !== 'enlisted' && (
            <p role="status" className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">
              {state.enlistment === 'no-period' ? t.issue.noPeriodBody : t.issue.notEnlistedBody}
            </p>
          )}
          {apiErrorMessage(error) && (
            <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
              {apiErrorMessage(error)}
            </p>
          )}
          <ActionBar>
            <ChangeSummary holdings={holdings} lines={lines} />
            <div className="flex flex-wrap gap-2">
              {holdings.length > 0 && lines.length > 0 && (
                <Button variant="quiet" onClick={() => setLines([])}>
                  {t.issue.returnAll}
                </Button>
              )}
              {handsOver || !edited ? (
                <Button disabled={!edited || nothingToSign || readOnly} onClick={onSign}>
                  {t.issue.continueSign}
                </Button>
              ) : (
                <Button disabled={isLoading || nothingToSign} onClick={() => void submit()}>
                  {isLoading ? t.issue.crediting : t.issue.credit}
                </Button>
              )}
            </div>
          </ActionBar>
          <FormHistory soldierId={state.soldier.id} />
        </>
      )}

      {step === 'sign' && (
        <Panel title={t.issue.sign.title}>
          <div className="space-y-4 px-4 py-4">
            <Tag tone={kind === 'RETURN' ? 'brass' : 'field'}>{t.issue.done.kind[kind]}</Tag>
            <div>
              <p className="mb-1.5 text-meta font-semibold text-ink-soft">{t.issue.sign.review}</p>
              <ul className="divide-y divide-rule rounded-ctl border border-rule">
                {changes.map((c) => (
                  <li key={c.itemId} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 truncate font-semibold">{c.name}</span>
                    <span className="flex shrink-0 items-center gap-2 text-meta tabular-nums">
                      <span className="text-graphite">{c.before === 0 ? t.issue.sign.none : c.before}</span>
                      <span aria-hidden="true">←</span>
                      <span className={`font-bold ${c.after === 0 ? 'text-oxide' : 'text-field-dark'}`}>{c.after === 0 ? t.issue.sign.none : c.after}</span>
                    </span>
                  </li>
                ))}
                {changes.length === 0 && <li className="px-3 py-2 text-meta text-graphite">{t.issue.noChange}</li>}
              </ul>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t.issue.sign.receiptNo}
                value={receiptNo}
                onChange={setReceiptNo}
                dir="ltr"
                hint={state.suggestedReceiptNo ? t.issue.sign.receiptHint : t.issue.sign.receiptHintNone}
              />
              <TextField label={t.issue.sign.notes} value={notes} onChange={setNotes} />
            </div>

            <div className="rounded-ctl border border-rule bg-card px-3 py-3">
              <p className="text-meta text-ink-soft">{t.issue.sign.declaration[kind === 'ISSUE' ? 'ISSUE' : 'UPDATE']}</p>
            </div>

            <SignaturePad value={signature} onChange={setSignature} disabled={isLoading} />

            {apiErrorMessage(error) && (
              <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
                {apiErrorMessage(error)}
              </p>
            )}

            <div className="flex gap-2">
              <Button onClick={() => void submit()} disabled={isLoading || !signature}>
                {isLoading ? t.issue.sign.submitting : t.issue.sign.submit}
              </Button>
              <Button variant="quiet" onClick={onBackToItems} disabled={isLoading}>
                {t.issue.back}
              </Button>
            </div>
            {!signature && <p className="text-meta text-graphite">{t.issue.sign.signatureRequired}</p>}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Who he is and where he stands, so a wrong soldier is caught before anything is signed to him. */
function SoldierCard({ state, onChangeSoldier }: { state: QmSoldierState; onChangeSoldier: () => void }) {
  const { nameOf } = useCompanies();
  const { soldier, latestForm } = state;
  return (
    <Panel
      title={`${soldier.firstName} ${soldier.lastName}`}
      action={
        <Button variant="quiet" size="sm" onClick={onChangeSoldier}>
          <span aria-hidden="true">⇄</span>
          {t.issue.changeSoldier}
        </Button>
      }
    >
      <div className="space-y-2 px-4 py-3">
        <div className="text-meta text-graphite">
          {nameOf(soldier.company)}
          {soldier.personalNumber ? ` · ${he.issue.personalNumber} ${soldier.personalNumber}` : ''}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag tone={state.holdings.length > 0 ? 'field' : 'neutral'}>{t.issue.holds(state.holdings.length)}</Tag>
          {state.armoryOpenCount > 0 && <Tag tone="brass">{t.issue.holdsArmory}</Tag>}
          {!soldier.isActive && <Tag tone="oxide">{he.soldiers.inactive}</Tag>}
          {soldier.isActive && state.enlistment !== 'enlisted' && <Tag tone="oxide">{t.issue.notEnlisted}</Tag>}
          {latestForm && <Tag>{t.issue.lastForm(latestForm.formNo, formatDateTime(latestForm.signedAt))}</Tag>}
        </div>
      </div>
    </Panel>
  );
}

/** Stays in view while the list is long, so the way forward is never scrolled off a phone. */
function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-card-raised/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lift backdrop-blur">
      {children}
    </div>
  );
}

function FormHistory({ soldierId }: { soldierId: string }) {
  const forms = useQmFormsQuery(soldierId);
  const rows = forms.data?.rows ?? [];
  return (
    <Panel title={t.issue.history}>
      {forms.isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="px-4 py-4 text-ink-soft">{t.issue.historyEmpty}</p>
      ) : (
        <ul className="divide-y divide-rule px-4">
          {rows.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t.issue.done.title(f.formNo)}</span>
                  <Tag tone={f.kind === 'RETURN' ? 'brass' : 'field'}>{t.issue.done.kind[f.kind]}</Tag>
                </div>
                <div className="text-micro text-graphite">
                  {formatDateTime(f.signedAt)} · {f.issuedByNameSnapshot} · {t.issue.done.lines(f._count.lines)}
                </div>
              </div>
              <a href={`/api/quartermaster/forms/${f.id}/print`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 shrink-0 items-center text-meta font-semibold text-field hover:underline">
                {t.issue.open}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Signed({ form, onNew }: { form: QmForm; onNew: () => void }) {
  const { nameOf } = useCompanies();
  const kind: QmFormKind = form.kind;
  return (
    <Panel title={form.signatureImage ? t.issue.done.title(form.formNo) : t.issue.done.titleCredit(form.formNo)}>
      <div className="stock-pop space-y-4 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{form.soldierNameSnapshot}</span>
          <span className="text-meta text-graphite">
            {nameOf(form.companySnapshot)} · {t.issue.done.lines(form.lines.length)}
          </span>
          <Tag tone={kind === 'RETURN' ? 'brass' : 'field'}>{t.issue.done.kind[kind]}</Tag>
        </div>
        <ul className="space-y-1">
          {form.lines.map((l) => (
            <li key={l.id} className="text-meta">
              <span className="font-semibold">{l.itemNameSnapshot}</span>
              <span className="text-graphite">
                {' · '}
                {l.quantity} {l.unitOfMeasure}
                {l.lineNotes ? ` · ${l.lineNotes}` : ''}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/quartermaster/forms/${form.id}/print`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center rounded-ctl bg-field px-4 text-body font-semibold text-white transition-colors hover:bg-field-bright"
          >
            {t.issue.done.open}
          </a>
          <Button variant="quiet" onClick={onNew}>
            {t.issue.done.another}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
