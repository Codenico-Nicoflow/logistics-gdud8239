import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useAddQmRasapMutation, useQmRasapsQuery, useRemoveQmRasapMutation, useSoldiersQuery } from '../../lib/api';
import { apiErrorMessage, Button, EmptyState, Modal, Panel, SearchField, Skeleton, Spinner, Tag } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { addressOf } from '../../app/navConfig';
import type { QmRasap, QmRasapCompany } from '../../lib/types';
import type { IssueLocationState } from './QuartermasterIssuePage';

const t = he.quartermaster.rasaps;

const formatDate = (iso: string): string => new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });

/**
 * The unit equipment of each company, on the names of its רס"פים. A company may have several (the מפקדה does); each
 * is an ordinary soldier of it and signs on the same forms as anyone, so naming him here only says whose list to show.
 * Read-only otherwise: equipment moves on a form.
 */
export function QuartermasterRasapsPage() {
  const rasaps = useQmRasapsQuery();
  const [choosing, setChoosing] = useState<QmRasapCompany | null>(null);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{t.title}</h1>
        <p className="mt-1 text-ink-soft">{t.subtitle}</p>
      </div>

      {rasaps.isLoading ? (
        <Skeleton />
      ) : (rasaps.data ?? []).length === 0 ? (
        <Panel>
          <EmptyState>{t.noCompanies}</EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {(rasaps.data ?? []).map((c, i) => (
            <CompanyBlock key={c.company} block={c} index={i} onAdd={() => setChoosing(c)} />
          ))}
        </div>
      )}

      {choosing && <ChooseRasap block={choosing} onClose={() => setChoosing(null)} />}
    </div>
  );
}

function CompanyBlock({ block, index, onAdd }: { block: QmRasapCompany; index: number; onAdd: () => void }) {
  return (
    <section className="qm-row" style={{ '--i': index } as CSSProperties}>
      <Panel title={block.companyName} action={block.totalUnits > 0 ? <Tag tone="field">{t.units(block.totalUnits)}</Tag> : undefined}>
        <div className="space-y-4 px-4 py-4">
          {block.rasaps.length === 0 && <p className="text-ink-soft">{t.noRasap}</p>}
          {block.rasaps.map((r) => (
            <RasapCard key={r.soldier.id} company={block.company} rasap={r} />
          ))}
          <Button size="sm" variant={block.rasaps.length === 0 ? 'primary' : 'quiet'} onClick={onAdd}>
            {t.add}
          </Button>
        </div>
      </Panel>
    </section>
  );
}

/** One רס"פ: who he is, what he holds with the notes, and the way to change it. */
function RasapCard({ company, rasap }: { company: string; rasap: QmRasap }) {
  const toast = useToast();
  const [remove, { isLoading }] = useRemoveQmRasapMutation();
  const { soldier } = rasap;
  const name = `${soldier.firstName} ${soldier.lastName}`;
  const state: IssueLocationState = { qmSoldier: { id: soldier.id, firstName: soldier.firstName, lastName: soldier.lastName } };
  const form = rasap.latestForm;

  async function take(): Promise<void> {
    const result = await remove({ company, soldierId: soldier.id });
    if ('data' in result) toast.success({ title: t.cleared, detail: name });
    else toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
  }

  return (
    <div className="space-y-3 rounded-panel border border-rule bg-card px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-body font-semibold">{name}</div>
          {soldier.personalNumber && <div className="text-micro text-graphite tabular-nums">{soldier.personalNumber}</div>}
        </div>
        <div className="flex items-center gap-2">
          {rasap.totalUnits > 0 && <Tag tone="field">{t.units(rasap.totalUnits)}</Tag>}
          <Button size="sm" variant="quiet" onClick={() => void take()} disabled={isLoading}>
            <span className="sr-only">{t.removeNamed(name)}</span>
            <span aria-hidden="true">{t.remove}</span>
          </Button>
        </div>
      </div>

      {/* The receipt number and the latest form, where they are needed, without opening anything. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-ctl border border-rule bg-card-raised px-3 py-2 text-meta">
        <span>
          <span className="text-graphite">{t.receiptNo} </span>
          {rasap.receiptNo ? <span className="font-bold tabular-nums" dir="ltr">{rasap.receiptNo}</span> : <span className="text-graphite">{t.noReceipt}</span>}
        </span>
        {form ? (
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="text-graphite">{t.lastForm(form.formNo, formatDate(form.signedAt))}</span>
            <a href={`/api/quartermaster/forms/${form.id}/print`} target="_blank" rel="noreferrer" className="font-semibold text-field hover:underline">
              {t.openLastForm}
            </a>
          </span>
        ) : (
          <span className="text-graphite">{t.noForm}</span>
        )}
      </div>

      {rasap.holdings.length === 0 ? (
        <p className="text-meta text-graphite">{t.holdsNothing}</p>
      ) : (
        <ul className="divide-y divide-rule rounded-ctl border border-rule bg-card-raised">
          {rasap.holdings.map((h) => (
            <li key={h.itemId} className="flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="font-semibold">{h.itemName}</div>
                {h.lineNotes && <div className="text-micro text-graphite">{h.lineNotes}</div>}
              </div>
              <span className="shrink-0 font-bold tabular-nums text-field-dark">
                {h.quantity} <span className="text-micro font-normal text-graphite">{h.unitOfMeasure}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-1.5">
        <Link
          to={addressOf('qmIssue')}
          state={state}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-ctl bg-field px-4 text-body font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-field-bright active:scale-[0.98] motion-reduce:transition-none sm:w-auto"
        >
          {t.update}
        </Link>
        <p className="text-micro text-graphite">{t.updateHint}</p>
      </div>
    </div>
  );
}

/** A soldier of that company only, found by name or מ.א.: the server refuses anyone else. */
function ChooseRasap({ block, onClose }: { block: QmRasapCompany; onClose: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const soldiers = useSoldiersQuery({ q: query, company: block.company, take: 8 }, { skip: query.length < 2 });
  const [add, { isLoading }] = useAddQmRasapMutation();
  const named = new Set(block.rasaps.map((r) => r.soldier.id));

  async function pick(soldierId: string): Promise<void> {
    const result = await add({ company: block.company, soldierId });
    if ('data' in result) {
      toast.success({ title: t.saved, detail: block.companyName });
      onClose();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Modal onClose={onClose}>
      <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
        <h2 className="text-lead font-semibold">{t.pickTitle(block.companyName)}</h2>
        <p className="text-meta text-graphite">{t.pickHint}</p>
      </header>
      <div className="space-y-3 px-4 py-4">
        <SearchField value={query} onSearch={setQuery} placeholder={he.issue.searchSoldier} autoFocus />
        {soldiers.isFetching && <Spinner />}
        {query.length >= 2 && !soldiers.isFetching && (
          <ul className="divide-y divide-rule">
            {(soldiers.data?.rows ?? []).length === 0 && <li className="py-6 text-center text-graphite">{t.pickNone}</li>}
            {soldiers.data?.rows.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={isLoading || named.has(s.id)}
                  onClick={() => void pick(s.id)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-1 py-2 text-start transition-colors hover:bg-card disabled:opacity-60"
                >
                  <span className="font-semibold">
                    {s.firstName} {s.lastName}
                  </span>
                  {named.has(s.id) ? <Tag>{t.already}</Tag> : s.personalNumber && <span className="text-meta text-graphite tabular-nums">{s.personalNumber}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Button variant="quiet" onClick={onClose}>
          {he.common.cancel}
        </Button>
      </div>
    </Modal>
  );
}
