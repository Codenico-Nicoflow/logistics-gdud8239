import { useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { useArmoryImportCommitMutation, useArmoryImportPreviewMutation } from '../../lib/api';
import { apiErrorMessage, Button, Checkbox, Modal, Panel, Tag, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { addressOf } from '../../app/navConfig';
import { he } from '../../i18n/he';
import type { ArmoryImportPlan, ArmoryImportResult, ArmoryChangeLine } from '../../lib/types';
import { useCompanies } from '../companies/useCompanies';

const t = he.armoryImport;
const MAX_BYTES = 8 * 1024 * 1024;
const LISTED = 12;

function Figure({ label, value, tone }: { label: string; value: number; tone?: 'oxide' | 'brass' }) {
  return (
    <div className="stock-pop rounded-ctl border border-rule bg-card-raised px-3 py-2.5">
      <div className={`text-title font-bold tabular-nums ${tone === 'oxide' ? 'text-oxide' : tone === 'brass' ? 'text-brass' : 'text-field-dark'}`}>{value}</div>
      <div className="text-micro text-graphite">{label}</div>
    </div>
  );
}

const lineText = (l: ArmoryChangeLine): string => `${l.item}${l.serial ? ` ${l.serial}` : ''}${l.quantity > 1 ? ` ×${l.quantity}` : ''}${l.note ? ` (${l.note})` : ''}`;

/**
 * Sync the armory with the צלמ sheet: choose the file, see exactly what would be signed and credited, confirm. The
 * confirm carries the preview's fingerprint, so the server applies only what was shown; a sync that would credit a large
 * share of what is held also asks for a typed word.
 */
export function ArmoryImportPage() {
  const toast = useToast();
  const input = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<ArmoryImportPlan | null>(null);
  const [fingerprint, setFingerprint] = useState('');
  const [result, setResult] = useState<ArmoryImportResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [dragging, setDragging] = useState(false);
  const [createSoldiers, setCreateSoldiers] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [preview, previewing] = useArmoryImportPreviewMutation();
  const [commit, committing] = useArmoryImportCommitMutation();

  const reset = (): void => {
    setFile(null);
    setPlan(null);
    setResult(null);
    setProblem(null);
    setTyped('');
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
    const res = await preview({ file, createSoldiers });
    if ('data' in res && res.data) {
      setPlan(res.data.plan);
      setFingerprint(res.data.fingerprint);
    } else if ('error' in res) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
    }
  }

  async function doSync(): Promise<void> {
    if (!file || !plan) return;
    setConfirming(false);
    const res = await commit({ file, createSoldiers, fingerprint, ...(plan.needsPhrase ? { confirm: typed.trim() } : {}) });
    setTyped('');
    if ('data' in res && res.data) {
      setResult(res.data.result);
      setPlan(null);
      toast.success({ title: t.done, detail: t.doneFigures(res.data.result.added, res.data.result.returned) });
    } else if ('error' in res) {
      const data = (res.error as { data?: { code?: string } }).data;
      // The armory moved on since the preview: what was shown is no longer what would happen, so show it again.
      if (data?.code === 'ARMORY_IMPORT_STALE') {
        toast.error({ title: t.stale });
        void check();
      } else {
        toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
      }
    }
  }

  const blocked = plan?.problems.some((p) => p.level === 'blocking') ?? false;
  const nothing = plan !== null && plan.totals.adds === 0 && plan.totals.returns === 0 && plan.totals.receipts === 0 && plan.totals.soldiersNew === 0;
  const phraseOk = !plan?.needsPhrase || typed.trim() === t.phrase;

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
                checked={createSoldiers}
                onChange={(v) => {
                  setCreateSoldiers(v);
                  // What was shown no longer matches what would happen.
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
            {committing.isLoading ? t.syncing : t.sync}
          </Button>
        </div>
      )}

      {result && <Done result={result} onAgain={reset} />}

      {confirming && plan && (
        <Modal onClose={() => setConfirming(false)} role="alertdialog" className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold">{t.confirmTitle}</h2>
            <p className="text-meta text-ink-soft">{t.confirmBody(plan.totals.adds, plan.totals.returns, plan.totals.soldiersNew)}</p>
            {plan.needsPhrase && (
              <>
                <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
                  {t.phraseBody(plan.returnShare.units, plan.returnShare.ofUnits)} <strong>{t.phrase}</strong>
                </p>
                <TextField label={t.phrase} value={typed} onChange={setTyped} required autoFocus />
              </>
            )}
            <div className="flex gap-2 pt-1">
              <Button onClick={() => void doSync()} disabled={!phraseOk}>
                {t.sync}
              </Button>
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

function PlanView({ plan }: { plan: ArmoryImportPlan }) {
  const { nameOf } = useCompanies();
  const [all, setAll] = useState(false);
  const shown = all ? plan.changes : plan.changes.slice(0, LISTED);
  const { totals } = plan;
  const tone = { new: 'field', existing: 'neutral', 'not-in-file': 'brass' } as const;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure label={t.figures.adds} value={totals.adds} />
        <Figure label={t.figures.returns} value={totals.returns} tone={totals.returns > 0 ? 'brass' : undefined} />
        <Figure label={t.figures.receipts} value={totals.receipts} />
        <Figure label={t.figures.unchanged} value={totals.unchanged} />
        <Figure label={t.figures.soldiersChanged} value={totals.soldiersChanged} />
        {totals.soldiersNew > 0 && <Figure label={t.figures.soldiersNew} value={totals.soldiersNew} />}
        {totals.skippedRows > 0 && <Figure label={t.figures.skipped} value={totals.skippedRows} tone="brass" />}
        {totals.flagged > 0 && <Figure label={t.figures.flagged} value={totals.flagged} tone="brass" />}
        {plan.review.total > 0 && <Figure label={t.figures.review} value={plan.review.total} tone="brass" />}
      </div>
      {plan.review.total > 0 && <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{t.reviewNote(plan.review.total)}</p>}

      <Panel title={t.problemsTitle}>
        {plan.problems.length === 0 ? (
          <p className="px-4 py-4 text-ink-soft">{t.none}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {plan.problems.slice(0, all ? undefined : LISTED).map((p, i) => (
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

      {plan.unknownItems.length > 0 && (
        <Panel title={`${t.unknownTitle} (${plan.unknownItems.length})`}>
          <p className="px-4 pt-3 text-meta text-ink-soft">{t.unknownBody}</p>
          <ul className="divide-y divide-rule">
            {plan.unknownItems.map((u) => (
              <li key={u.name} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="font-semibold">{u.name}</span>
                <Tag tone="brass">{t.unknownRows(u.rows)}</Tag>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {plan.unmatchedSoldiers.length > 0 && (
        <Panel title={`${t.unmatchedTitle} (${plan.unmatchedSoldiers.length})`}>
          <p className="px-4 pt-3 text-meta text-ink-soft">{t.unmatchedBody}</p>
          <ul className="divide-y divide-rule">
            {plan.unmatchedSoldiers.slice(0, LISTED).map((s) => (
              <li key={`${s.name}-${s.company}`} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="font-semibold">
                  {s.name} <span className="text-meta font-normal text-graphite">· {s.company}</span>
                </span>
                <Tag tone="oxide">{t.unknownRows(s.rows)}</Tag>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title={`${t.changesTitle} (${plan.changes.length})`}>
        {plan.changes.length === 0 ? (
          <p className="px-4 py-4 text-ink-soft">{t.noChanges}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {shown.map((c, i) => (
              <li key={`${c.name}-${i}`} className="space-y-1.5 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold">{c.name}</span>
                    {c.company && <span className="text-micro text-graphite"> · {nameOf(c.company)}</span>}
                  </div>
                  <Tag tone={tone[c.status]}>{t.status[c.status]}</Tag>
                </div>
                {c.adds.length > 0 && (
                  <p className="flex items-start gap-2 text-meta">
                    <Tag tone="field">{t.add}</Tag>
                    <span>{c.adds.map(lineText).join(', ')}</span>
                  </p>
                )}
                {c.returns.length > 0 && (
                  <p className="flex items-start gap-2 text-meta">
                    <Tag tone="brass">{t.ret}</Tag>
                    <span>{c.returns.map(lineText).join(', ')}</span>
                  </p>
                )}
                {c.receipts > 0 && <p className="text-micro text-graphite">{t.receiptsOf(c.receipts)}</p>}
              </li>
            ))}
          </ul>
        )}
        {plan.changes.length > LISTED && !all && (
          <div className="border-t border-rule px-4 py-2">
            <Button variant="quiet" size="sm" onClick={() => setAll(true)}>
              {t.more(plan.changes.length - LISTED)}
            </Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Done({ result, onAgain }: { result: ArmoryImportResult; onAgain: () => void }) {
  return (
    <Panel title={t.done}>
      <div className="stock-pop space-y-4 px-4 py-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label={t.figures.adds} value={result.added} />
          <Figure label={t.figures.returns} value={result.returned} />
          <Figure label={t.figures.receipts} value={result.receipts} />
          {result.soldiersCreated > 0 && <Figure label={t.figures.soldiersNew} value={result.soldiersCreated} />}
          {result.flagged > 0 && <Figure label={t.figures.flagged} value={result.flagged} tone="brass" />}
        </div>
        <div className="flex flex-wrap gap-2">
          {result.review > 0 && (
            <Link to={addressOf('attention')} className="inline-flex min-h-11 items-center rounded-ctl bg-brass px-4 text-body font-semibold text-white transition-colors hover:opacity-90">
              {t.toAttention} ({result.review})
            </Link>
          )}
          <Link to={addressOf('documents')} className="inline-flex min-h-11 items-center rounded-ctl bg-field px-4 text-body font-semibold text-white transition-colors hover:bg-field-bright">
            {t.toSignatures}
          </Link>
          <Button variant="quiet" onClick={onAgain}>
            {t.reset}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
