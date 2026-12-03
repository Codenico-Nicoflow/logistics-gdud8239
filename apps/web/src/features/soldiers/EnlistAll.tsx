import { useState } from 'react';
import { Button, Modal, Spinner, Tag, apiErrorMessage } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { useEnlistAllMutation, useEnlistAllPreviewQuery } from '../../lib/api';

const t = he.soldiers.enlistAll;

/**
 * Admin only: mark every active soldier מחויל for the active תקופת שרות at once, for the start of a תעסוקה when nearly
 * everyone is called up. It shows the size first; it is not destructive (each soldier can be un-enlisted after), so
 * a confirmation is enough and no phrase is typed.
 */
export function EnlistAll() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const preview = useEnlistAllPreviewQuery(undefined, { skip: !open });
  const [run, { isLoading }] = useEnlistAllMutation();
  const data = preview.data;

  async function submit(): Promise<void> {
    const result = await run();
    if (result.data) {
      toast.success({ title: t.done(result.data.enlisted) });
      setOpen(false);
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        {t.action}
      </Button>
      {open && (
        <Modal onClose={() => (isLoading ? undefined : setOpen(false))} role="alertdialog" className="w-full max-w-sm">
          <div className="space-y-3 px-5 py-5">
            <h2 className="text-lead font-semibold">{t.title}</h2>
            {preview.isLoading || !data ? (
              <Spinner />
            ) : data.period === null ? (
              <p className="text-meta text-oxide">{t.noPeriod}</p>
            ) : (
              <>
                <p className="text-meta text-ink-soft">{t.body(data.period)}</p>
                {data.toEnlist === 0 ? <p className="text-meta text-graphite">{t.nothing}</p> : <Tag tone="field">{t.stats(data.toEnlist, data.alreadyEnlisted)}</Tag>}
              </>
            )}
            <div className="flex gap-2 pt-1">
              <Button onClick={() => void submit()} disabled={isLoading || !data || data.toEnlist === 0}>
                {isLoading ? t.working : t.confirm}
              </Button>
              <Button variant="quiet" onClick={() => setOpen(false)} disabled={isLoading}>
                {he.common.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
