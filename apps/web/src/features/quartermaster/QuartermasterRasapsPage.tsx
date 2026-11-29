import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useQmRasapsQuery, useSetQmRasapMutation, useSoldiersQuery } from '../../lib/api';
import { apiErrorMessage, Button, EmptyState, Modal, Panel, SearchField, Skeleton, Spinner, Tag } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { addressOf } from '../../app/navConfig';
import type { QmRasapCompany } from '../../lib/types';
import type { IssueLocationState } from './QuartermasterIssuePage';

const t = he.quartermaster.rasaps;

/**
 * The unit equipment of each company, on the name of its רס"פ. He is an ordinary soldier of the company and signs on
 * the same forms as anyone; naming him here only says whose list to show. Read-only otherwise: equipment moves on a form.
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
            <CompanyBlock key={c.company} block={c} index={i} onChoose={() => setChoosing(c)} />
          ))}
        </div>
      )}

      {choosing && <ChooseRasap block={choosing} onClose={() => setChoosing(null)} />}
    </div>
  );
}

function CompanyBlock({ block, index, onChoose }: { block: QmRasapCompany; index: number; onChoose: () => void }) {
  const toast = useToast();
  const [setRasap, { isLoading }] = useSetQmRasapMutation();
  const { rasap } = block;
  const name = rasap ? `${rasap.firstName} ${rasap.lastName}` : null;

  async function clear(): Promise<void> {
    const result = await setRasap({ company: block.company, soldierId: null });
    if ('data' in result) toast.success({ title: t.cleared, detail: block.companyName });
    else toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
  }

  const state: IssueLocationState | undefined = rasap ? { qmSoldier: { id: rasap.id, firstName: rasap.firstName, lastName: rasap.lastName } } : undefined;

  return (
    <section className="qm-row" style={{ '--i': index } as CSSProperties}>
      <Panel title={block.companyName} action={block.totalUnits > 0 ? <Tag tone="field">{t.units(block.totalUnits)}</Tag> : undefined}>
        <div className="space-y-4 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {name ? (
              <div className="min-w-0">
                <div className="text-body font-semibold">{name}</div>
                {rasap?.personalNumber && <div className="text-micro text-graphite tabular-nums">{rasap.personalNumber}</div>}
              </div>
            ) : (
              <div className="text-ink-soft">{t.noRasap}</div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={name ? 'quiet' : 'primary'} onClick={onChoose}>
                {name ? t.change : t.set}
              </Button>
              {name && (
                <Button size="sm" variant="quiet" onClick={() => void clear()} disabled={isLoading}>
                  {t.clear}
                </Button>
              )}
            </div>
          </div>

          {rasap && (
            <>
              {block.holdings.length === 0 ? (
                <p className="text-meta text-graphite">{t.holdsNothing}</p>
              ) : (
                <ul className="divide-y divide-rule rounded-ctl border border-rule">
                  {block.holdings.map((h) => (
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
              <Link
                to={addressOf('qmIssue')}
                state={state}
                className="inline-flex min-h-11 items-center rounded-ctl bg-field px-4 text-body font-semibold text-white transition-colors hover:bg-field-bright"
              >
                {t.update}
              </Link>
            </>
          )}
        </div>
      </Panel>
    </section>
  );
}

/** A soldier of that company only, found by name or מ.א.: the server refuses anyone else. */
function ChooseRasap({ block, onClose }: { block: QmRasapCompany; onClose: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const soldiers = useSoldiersQuery({ q: query, company: block.company, take: 8 }, { skip: query.length < 2 });
  const [setRasap, { isLoading }] = useSetQmRasapMutation();

  async function pick(soldierId: string): Promise<void> {
    const result = await setRasap({ company: block.company, soldierId });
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
                  disabled={isLoading}
                  onClick={() => void pick(s.id)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-1 py-2 text-start transition-colors hover:bg-card disabled:opacity-60"
                >
                  <span className="font-semibold">
                    {s.firstName} {s.lastName}
                  </span>
                  {s.personalNumber && <span className="text-meta text-graphite tabular-nums">{s.personalNumber}</span>}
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
