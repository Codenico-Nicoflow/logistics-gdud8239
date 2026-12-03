import { useState } from 'react';
import { Button, Modal, TextField, apiErrorMessage } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { useReturnSoldierMutation, useReturnSoldiersMutation } from '../../lib/api';
import type { SoldierSummary } from '../../lib/types';

const t = he.soldiers.returnAll;

/** What the server says when אפסנאות still holds equipment on the soldier (the last item out is held back). */
function heldByQuartermaster(error: unknown): number | null {
  const data = (error as { data?: { code?: unknown; kinds?: unknown } } | null)?.data;
  return data?.code === 'QM_OPEN_EQUIPMENT' && typeof data.kinds === 'number' ? data.kinds : null;
}

/**
 * זכה את כל הציוד of one soldier, in one step instead of item by item. Logistics and admin may do it; if אפסנאות
 * still has equipment on him the server holds it back, and only an admin gets to go on, with a reason.
 */
export function ReturnAllDialog({ soldier, isAdmin, onClose }: { soldier: SoldierSummary; isAdmin: boolean; onClose: () => void }) {
  const toast = useToast();
  const [run, { isLoading }] = useReturnSoldierMutation();
  const [kinds, setKinds] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const name = `${soldier.firstName} ${soldier.lastName}`;
  const needsReason = kinds !== null && isAdmin;

  async function submit(): Promise<void> {
    setError(null);
    const result = await run({ soldierId: soldier.id, ...(needsReason ? { qmOverrideReason: reason.trim() } : {}) });
    if (result.data) {
      toast.success({ title: t.done(result.data.signatures), detail: name });
      onClose();
      return;
    }
    const held = heldByQuartermaster(result.error);
    if (held !== null) setKinds(held);
    else setError(apiErrorMessage(result.error) ?? he.toast.failed);
  }

  return (
    <Modal onClose={isLoading ? () => undefined : onClose} role="alertdialog" className="w-full max-w-sm">
      <div className="space-y-3 px-5 py-5">
        <h2 className="text-lead font-semibold">{t.title(name)}</h2>
        <p className="text-meta text-ink-soft">{t.body(soldier.openSignatureCount)}</p>
        {kinds !== null && <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{t.qmBlocked(kinds)}</p>}
        {needsReason && <TextField label={t.qmReason} value={reason} onChange={setReason} required />}
        {error && <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">{error}</p>}
        <div className="flex gap-2 pt-1">
          <Button
            variant="danger"
            onClick={() => void submit()}
            disabled={isLoading || (kinds !== null && !isAdmin) || (needsReason && reason.trim().length < 3)}
          >
            {isLoading ? t.working : needsReason ? t.override : t.confirm}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Admin only: the same for the soldiers ticked in the list. The reason is written into every movement. */
export function ReturnPickedDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [run, { isLoading }] = useReturnSoldiersMutation();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    setError(null);
    const result = await run({ soldierIds: ids, reason: reason.trim() });
    if (result.data) {
      toast.success({ title: t.pickedDone(result.data.signatures, result.data.soldiers) });
      onDone();
    } else {
      setError(apiErrorMessage(result.error) ?? he.toast.failed);
    }
  }

  return (
    <Modal onClose={isLoading ? () => undefined : onClose} role="alertdialog" className="w-full max-w-sm">
      <div className="space-y-3 px-5 py-5">
        <h2 className="text-lead font-semibold text-oxide">{t.pickedTitle(ids.length)}</h2>
        <p className="text-meta text-ink-soft">{t.pickedBody}</p>
        <TextField label={t.pickedReason} value={reason} onChange={setReason} required />
        {error && <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">{error}</p>}
        <div className="flex gap-2 pt-1">
          <Button variant="danger" onClick={() => void submit()} disabled={isLoading || reason.trim().length < 3}>
            {isLoading ? t.working : t.pickedAction}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
