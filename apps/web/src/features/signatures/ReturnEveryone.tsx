import { useState } from 'react';
import { Button, Modal, Spinner, Tag, TextField, apiErrorMessage } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { useReturnEveryoneMutation, useReturnEveryonePreviewQuery } from '../../lib/api';

const t = he.documents.returnEveryone;

/**
 * Admin only: credit every open armory signature of the battalion in one step, e.g. at the end of a period. Heavy on
 * purpose: it shows the size of it first, asks for a reason (written into every movement) and for a typed phrase.
 */
export function ReturnEveryone() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const preview = useReturnEveryonePreviewQuery(undefined, { skip: !open });
  const [run, { isLoading }] = useReturnEveryoneMutation();
  const data = preview.data;

  function close(): void {
    if (isLoading) return;
    setOpen(false);
    setTyped('');
    setReason('');
  }

  async function submit(): Promise<void> {
    const result = await run({ confirm: typed.trim(), reason: reason.trim() });
    if (result.data) {
      toast.success({ title: t.done(result.data.signatures, result.data.soldiers) });
      setOpen(false);
      setTyped('');
      setReason('');
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  const ready = typed.trim() === t.phrase && reason.trim().length >= 3 && (data?.signatures ?? 0) > 0;

  return (
    <>
      <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
        {t.action}
      </Button>
      {open && (
        <Modal onClose={close} role="alertdialog" className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold text-oxide">{t.title}</h2>
            <p className="text-meta text-ink-soft">{t.body}</p>
            {preview.isLoading || !data ? (
              <Spinner />
            ) : data.signatures === 0 ? (
              <p className="text-meta text-graphite">{t.nothing}</p>
            ) : (
              <div className="space-y-2">
                <Tag tone="oxide">{t.stats(data.signatures, data.soldiers, data.units)}</Tag>
                {data.skippedStored > 0 && <p className="text-meta text-ink-soft">{t.stored(data.skippedStored)}</p>}
                {data.withQuartermaster > 0 && <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{t.withQm(data.withQuartermaster)}</p>}
              </div>
            )}
            <TextField label={t.reason} value={reason} onChange={setReason} required />
            <TextField label={t.type(t.phrase)} value={typed} onChange={setTyped} required />
            <div className="flex gap-2 pt-1">
              <Button variant="danger" onClick={() => void submit()} disabled={!ready || isLoading}>
                {isLoading ? t.working : t.confirm}
              </Button>
              <Button variant="quiet" onClick={close} disabled={isLoading}>
                {he.common.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
