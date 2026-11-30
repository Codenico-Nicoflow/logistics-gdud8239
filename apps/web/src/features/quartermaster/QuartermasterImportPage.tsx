import { useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQmImportCommitMutation, useQmImportPreviewMutation, useQmResetMutation, useQmResetPreviewQuery } from '../../lib/api';
import { apiErrorMessage, Button, Checkbox, Modal, Panel, Tag, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { addressOf } from '../../app/navConfig';
import { he } from '../../i18n/he';
import type { QmImportPlan, QmImportResult, QmResetCounts } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';

const t = he.quartermaster.import;
const MAX_BYTES = 8 * 1024 * 1024;
const LISTED = 12;

/** One of the numbers a person checks before saying yes. */
function Figure({ label, value, tone }: { label: string; value: number; tone?: 'oxide' | 'brass' }) {
  return (
    <div className="stock-pop rounded-ctl border border-rule bg-card-raised px-3 py-2.5">
      <div className={`text-title font-bold tabular-nums ${tone === 'oxide' ? 'text-oxide' : tone === 'brass' ? 'text-brass' : 'text-field-dark'}`}>{value}</div>
      <div className="text-micro text-graphite">{label}</div>
    </div>
  );
}

/**
 * The one-time import from the spreadsheet: choose the file, see what it would do, confirm. Nothing is saved until
 * the last step, and a problem that blocks the import is shown before the button is ever offered.
 */
export function QuartermasterImportPage() {
  const toast = useToast();
  const input = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<QmImportPlan | null>(null);
  const [result, setResult] = useState<QmImportResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [dragging, setDragging] = useState(false);
  // On by default, and always shown: it decides whether the equipment of blocks the app cannot place is kept or left out.
  const [createMissing, setCreateMissing] = useState(true);
  const [createSoldiers, setCreateSoldiers] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [preview, previewing] = useQmImportPreviewMutation();
  const [commit, committing] = useQmImportCommitMutation();

  const reset = (): void => {
    setFile(null);
    setPlan(null);
    setResult(null);
    setProblem(null);
    if (input.current) input.current.value = '';
  };

  function choose(picked: File | null | undefined): void {
    if (!picked) return;
    setPlan(null);
    setResult(null);
    if (!picked.name.toLowerCase().endsWith('.xlsx')) return void setProblem(t.onlyXlsx);
    if (picked.size > MAX_BYTES) return void setProblem(t.tooBig);
    setProblem(null);
    setFile(picked);
  }

  const onDrop = (e: DragEvent<HTMLLabelElement>): void => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files[0]);
  };

  async function check(): Promise<void> {
    if (!file) return;
    const res = await preview({ file, createMissing, createSoldiers });
    if ('data' in res && res.data) setPlan(res.data.plan);
    else if ('error' in res) toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
  }

  async function doImport(): Promise<void> {
    if (!file) return;
    setConfirming(false);
    const res = await commit({ file, createMissing, createSoldiers });
    if ('data' in res && res.data) {
      setResult(res.data.result);
      setPlan(null);
      toast.success({ title: t.done, detail: t.doneFigures(res.data.result.itemsCreated, res.data.result.forms, res.data.result.rasapsSet) });
    } else if ('error' in res) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
    }
  }

  const blocked = plan?.problems.some((p) => p.level === 'blocking') ?? false;
  // Moving existing items to the file's order is something to import too, so a re-import that only re-orders is not "nothing".
  const nothing = plan !== null && plan.totals.itemsNew === 0 && plan.totals.itemsReordered === 0 && plan.totals.soldiersImport === 0 && plan.rasaps.every((r) => !r.willSet);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>

      {!result && (
        <Panel title={t.howTitle}>
          <ul className="list-disc space-y-1.5 px-4 py-4 ps-8 text-meta text-ink-soft">
            {t.how.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Panel>
      )}

      {!result && (
        <Panel>
          <div className="space-y-3 px-4 py-4">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-panel border-2 border-dashed px-4 py-6 text-center transition-[background-color,border-color,transform] duration-200 motion-reduce:transition-none ${
                dragging ? 'scale-[1.01] border-field bg-field-wash' : 'border-rule-strong bg-card hover:bg-card-raised'
              }`}
            >
              <span className="text-body font-semibold text-field-dark">{t.pick}</span>
              <span className="text-meta text-graphite">{t.drop}</span>
              <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
            </label>
            {file && <p className="text-meta font-semibold">{t.chosen(file.name)}</p>}
            <div className="rounded-ctl border border-rule bg-card px-3 py-2">
              <Checkbox
                checked={createMissing}
                onChange={(v) => {
                  setCreateMissing(v);
                  // What was shown no longer matches what would happen.
                  setPlan(null);
                }}
                label={t.createMissing}
              />
              <p className="ps-9 text-micro text-graphite">{t.createMissingHint}</p>
              <Checkbox
                checked={createSoldiers}
                onChange={(v) => {
                  setCreateSoldiers(v);
                  setPlan(null);
                }}
                label={t.createSoldiers}
              />
              <p className="ps-9 text-micro text-graphite">{t.createSoldiersHint}</p>
            </div>
            {problem && (
              <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
                {problem}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void check()} disabled={!file || previewing.isLoading}>
                {previewing.isLoading ? t.checking : t.check}
              </Button>
              {file && (
                <Button variant="quiet" onClick={reset} disabled={previewing.isLoading || committing.isLoading}>
                  {t.reset}
                </Button>
              )}
            </div>
          </div>
        </Panel>
      )}

      {plan && <PlanView plan={plan} />}

      {plan && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-card-raised/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lift backdrop-blur">
          <p className={`text-meta font-semibold ${blocked ? 'text-oxide' : 'text-graphite'}`}>{blocked ? t.blockedNote : nothing ? t.nothingNote : ''}</p>
          <Button onClick={() => setConfirming(true)} disabled={blocked || nothing || committing.isLoading}>
            {committing.isLoading ? t.importing : t.import}
          </Button>
        </div>
      )}

      {result && <Done result={result} onAgain={reset} />}

      <StartOver onErased={reset} />

      {confirming && plan && (
        <Modal onClose={() => setConfirming(false)} role="alertdialog" className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold">{t.confirmTitle}</h2>
            <p className="text-meta text-ink-soft">{t.confirmBody(plan.totals.itemsNew, plan.totals.soldiersImport, plan.totals.units, plan.totals.itemsReordered, plan.totals.companiesCreated, plan.totals.standInsCreated, plan.totals.soldiersCreated - plan.totals.standInsCreated)}</p>
            <div className="flex gap-2 pt-1">
              <Button onClick={() => void doImport()}>{t.import}</Button>
              <Button variant="quiet" onClick={() => setConfirming(false)}>
                {he.common.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function PlanView({ plan }: { plan: QmImportPlan }) {
  const { nameOf } = useCompanies();
  const [all, setAll] = useState(false);
  const [allCreated, setAllCreated] = useState(false);
  // A company the import would create has no name in the app yet: the sheet's own is shown.
  const companyLabel = (code: string): string => (code.startsWith('new:') ? (plan.newCompanies.find((c) => `new:${c.key}` === code)?.name ?? code.slice(4)) : nameOf(code));
  const soldiers = plan.soldiers.filter((s) => s.status !== 'import' || s.lines.length > 0);
  const creates = plan.soldiers.filter((s) => s.create);
  const shown = all ? soldiers : soldiers.slice(0, LISTED);
  const { totals } = plan;
  const statusTone = { import: 'field', 'has-equipment': 'neutral', unmatched: 'oxide' } as const;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Figure label={t.figures.itemsNew} value={totals.itemsNew} />
        <Figure label={t.figures.itemsExisting} value={totals.itemsExisting} />
        <Figure label={t.figures.reordered} value={totals.itemsReordered} />
        {totals.companiesCreated > 0 && <Figure label={t.figures.newCompanies} value={totals.companiesCreated} />}
        {totals.standInsCreated > 0 && <Figure label={t.figures.standIns} value={totals.standInsCreated} />}
        {totals.soldiersCreated - totals.standInsCreated > 0 && <Figure label={t.figures.newSoldiers} value={totals.soldiersCreated - totals.standInsCreated} />}
        <Figure label={t.figures.soldiers} value={totals.soldiersImport} />
        <Figure label={t.figures.units} value={totals.units} />
        <Figure label={t.figures.skipped} value={totals.soldiersSkipped} tone={totals.soldiersSkipped > 0 ? 'brass' : undefined} />
        <Figure label={t.figures.unmatched} value={totals.soldiersUnmatched} tone={totals.soldiersUnmatched > 0 ? 'oxide' : undefined} />
      </div>

      <Panel title={t.problemsTitle}>
        {plan.problems.length === 0 ? (
          <p className="px-4 py-4 text-ink-soft">{t.none}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {plan.problems.map((p, i) => (
              <li key={`${i}-${p.text}`} className="qm-row flex items-start gap-3 px-4 py-3" style={{ '--i': Math.min(i, 12) } as CSSProperties}>
                <span className="mt-0.5 shrink-0">
                  <Tag tone={p.level === 'blocking' ? 'oxide' : 'brass'}>{p.level === 'blocking' ? t.blocking : t.warning}</Tag>
                </span>
                <span className="text-meta">{p.text}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {(plan.newCompanies.length > 0 || creates.length > 0) && (
        <Panel title={t.createsTitle}>
          <p className="px-4 pt-3 text-meta text-ink-soft">{t.createsBody}</p>
          <ul className="divide-y divide-rule">
            {plan.newCompanies.map((c) => (
              <li key={`c-${c.key}`} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="font-semibold">{c.name}</span>
                <Tag tone="brass">{t.createsCompany}</Tag>
              </li>
            ))}
            {(allCreated ? creates : creates.slice(0, LISTED)).map((s) => (
              <li key={`s-${s.name}-${s.company}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-micro text-graphite">
                    {companyLabel(s.company)}
                    {s.create?.personalNumber ? ` · ${s.create.personalNumber}` : ''} · {s.lines.reduce((sum, l) => sum + l.quantity, 0)}
                  </div>
                </div>
                <Tag tone="brass">{s.create?.kind === 'standIn' ? t.createsStandIn : t.createsSoldier}</Tag>
              </li>
            ))}
          </ul>
          {creates.length > LISTED && !allCreated && (
            <div className="border-t border-rule px-4 py-2">
              <Button variant="quiet" size="sm" onClick={() => setAllCreated(true)}>
                {t.createsMore(creates.length - LISTED)}
              </Button>
            </div>
          )}
        </Panel>
      )}

      {plan.rasaps.length > 0 && (
        <Panel title={t.rasapsTitle}>
          <ul className="divide-y divide-rule">
            {plan.rasaps.map((r) => (
              <li key={r.company} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span>
                  <span className="font-semibold">{nameOf(r.company)}</span>
                  {r.name && <span className="text-meta text-graphite"> · {r.name}</span>}
                </span>
                {r.soldierId ? <Tag tone={r.willSet ? 'field' : 'neutral'}>{r.willSet ? t.rasapSet : t.rasapKept}</Tag> : <Tag tone="brass">{t.rasapMissing}</Tag>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title={`${t.soldiersTitle} (${soldiers.length})`}>
        <ul className="divide-y divide-rule">
          {shown.map((s, i) => (
            <li key={`${s.soldierId ?? s.name}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0">
                <div className="font-semibold">{s.name}</div>
                <div className="text-micro text-graphite">
                  {companyLabel(s.company)} · {s.lines.map((l) => `${l.item} ×${l.quantity}`).join(', ')}
                </div>
              </div>
              <Tag tone={statusTone[s.status]}>{t.status[s.status]}</Tag>
            </li>
          ))}
        </ul>
        {soldiers.length > LISTED && !all && (
          <div className="border-t border-rule px-4 py-2">
            <Button variant="quiet" size="sm" onClick={() => setAll(true)}>
              {t.more(soldiers.length - LISTED)}
            </Button>
          </div>
        )}
      </Panel>

      <Panel title={`${t.itemsTitle} (${plan.items.length})`}>
        <ul className="divide-y divide-rule">
          {plan.items.map((i) => (
            <li key={i.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <span className="font-semibold">{i.name}</span>
              <span className="flex items-center gap-2 text-meta text-graphite">
                <span className="tabular-nums">
                  {t.item.stock} {i.stock}
                </span>
                {i.showInGrid && <Tag>{t.item.grid}</Tag>}
                <Tag tone={i.isNew ? 'field' : 'neutral'}>{i.isNew ? t.item.new : t.item.existing}</Tag>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function Done({ result, onAgain }: { result: QmImportResult; onAgain: () => void }) {
  return (
    <Panel title={t.done}>
      <div className="stock-pop space-y-4 px-4 py-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label={t.figures.itemsNew} value={result.itemsCreated} />
          <Figure label={t.figures.reordered} value={result.itemsReordered} />
          <Figure label={t.figures.soldiers} value={result.forms} />
          <Figure label={t.figures.units} value={result.units} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={addressOf('qmGrid')} className="inline-flex min-h-11 items-center rounded-ctl bg-field px-4 text-body font-semibold text-white transition-colors hover:bg-field-bright">
            {t.toGrid}
          </Link>
          <Link to={addressOf('qmCatalog')} className="inline-flex min-h-11 items-center rounded-ctl border border-rule-strong px-4 text-body font-semibold text-ink-soft transition-colors hover:bg-card">
            {t.toCatalog}
          </Link>
          <Button variant="quiet" onClick={onAgain}>
            {t.reset}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

const COUNT_KEYS: (keyof QmResetCounts)[] = ['items', 'forms', 'movements', 'counts', 'holdings', 'rasaps'];

/**
 * Starting the אפסנאות over, while it is still being set up. The signed forms and the history cannot be deleted from
 * anywhere else in the app, so this is deliberately a heavy step: it shows exactly what will go, and asks for a word to
 * be typed. It touches nothing but the אפסנאות of this battalion.
 */
function StartOver({ onErased }: { onErased: () => void }) {
  const toast = useToast();
  const counts = useQmResetPreviewQuery();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [erase, { isLoading }] = useQmResetMutation();
  const t2 = t.startOver;
  const total = counts.data ? COUNT_KEYS.reduce((sum, k) => sum + (counts.data?.[k] ?? 0), 0) : 0;

  async function submit(): Promise<void> {
    const result = await erase({ confirm: typed });
    if ('data' in result) {
      toast.success({ title: t2.done });
      setOpen(false);
      setTyped('');
      onErased();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Panel title={t2.title}>
      <div className="space-y-3 px-4 py-4">
        <p className="text-meta text-ink-soft">{t2.body}</p>
        {counts.data && total > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {COUNT_KEYS.filter((k) => (counts.data?.[k] ?? 0) > 0).map((k) => (
              <li key={k}>
                <Tag tone="oxide">
                  {t2.counts[k]} {counts.data?.[k]}
                </Tag>
              </li>
            ))}
          </ul>
        ) : (
          counts.data && <p className="text-meta text-graphite">{t2.empty}</p>
        )}
        <Button variant="danger" onClick={() => setOpen(true)} disabled={total === 0}>
          {t2.action}
        </Button>
      </div>

      {open && counts.data && (
        <Modal onClose={() => (isLoading ? undefined : setOpen(false))} role="alertdialog" className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold text-oxide">{t2.confirmTitle}</h2>
            <p className="text-meta text-ink-soft">{t2.confirmBody}</p>
            <ul className="flex flex-wrap gap-2">
              {COUNT_KEYS.filter((k) => (counts.data?.[k] ?? 0) > 0).map((k) => (
                <li key={k}>
                  <Tag tone="oxide">
                    {t2.counts[k]} {counts.data?.[k]}
                  </Tag>
                </li>
              ))}
            </ul>
            <TextField label={t2.type(t2.phrase)} value={typed} onChange={setTyped} required autoFocus />
            <div className="flex gap-2 pt-1">
              <Button variant="danger" onClick={() => void submit()} disabled={typed.trim() !== t2.phrase || isLoading}>
                {isLoading ? t2.deleting : t2.confirmAction}
              </Button>
              <Button variant="quiet" onClick={() => setOpen(false)} disabled={isLoading}>
                {he.common.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
