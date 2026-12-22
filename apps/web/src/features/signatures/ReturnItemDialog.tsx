import { useState } from 'react';
import { useReturnItemMutation } from '../../lib/api';
import { apiErrorMessage, Button, Modal, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { storedQty } from '../ifsun/StoreDialog';
import { he } from '../../i18n/he';
import type { HolderSignature, SignatureHolder } from '../../lib/types';

/** Units of a signature that can be credited here: stored ones are credited from the אפסון screen, which closes their record too. */
export const returnableQty = (s: HolderSignature): number => s.quantity - storedQty(s);

/**
 * Crediting one item the soldier handed back, without opening the whole
 * signature or re-signing what he keeps: one call against that signature
 * (a bulk line may come back partly, a מסד always whole).
 */
export function ReturnItemDialog({
  holder,
  signature,
  isAdmin,
  onClose,
}: {
  holder: SignatureHolder;
  signature: HolderSignature;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const [returnItem, { isLoading }] = useReturnItemMutation();
  const toast = useToast();
  const max = returnableQty(signature);
  const canPickQty = signature.itemInstance === null && max > 1;
  const [qty, setQty] = useState(String(max));
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const n = Number(qty);
  const qtyValid = !canPickQty || (Number.isInteger(n) && n >= 1 && n <= max);
  // Same hold-back as "זכה הכל": the last armory item cannot go while אפסנאות still holds equipment on his name.
  // Only the whole last line clears him; a partial return or a line with stored units leaves him something.
  const clearsHim = holder.signatures.length === 1 && stillWhole(signature, canPickQty ? n : max);
  const heldByQm = holder.qmKinds > 0 && clearsHim;
  const needsReason = heldByQm && isAdmin;
  const blocked = heldByQm && !isAdmin;

  async function submit(): Promise<void> {
    setError(null);
    const result = await returnItem({
      id: signature.id,
      ...(canPickQty ? { quantity: n } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(needsReason ? { qmOverrideReason: reason.trim() } : {}),
    });
    if ('error' in result) {
      setError(apiErrorMessage(result.error) ?? he.toast.failed);
      return;
    }
    toast.success({ title: he.returnItem.success(signature.item.name), detail: `${holder.firstName} ${holder.lastName}` });
    onClose();
  }

  return (
    <Modal onClose={onClose} className="w-full max-w-sm">
      <div className="space-y-3 px-5 py-5">
        <h2 className="text-lead font-semibold">{he.returnItem.title}</h2>
        <p className="text-meta text-ink-soft">
          {he.documents.returnItemBody(`${holder.firstName} ${holder.lastName}`, signature.item.name, signature.itemInstance?.serial ?? null)}
        </p>
        {canPickQty && (
          <TextField
            label={he.returnItem.quantityLabel}
            hint={he.returnItem.partialHint(max)}
            type="number"
            inputMode="numeric"
            value={qty}
            onChange={setQty}
            required
          />
        )}
        <TextField label={he.returnItem.notesLabel} value={notes} onChange={setNotes} />
        {holder.qmKinds > 0 && clearsHim && (
          <p className="rounded-ctl bg-brass-wash px-3 py-2 text-meta text-brass">{he.documents.qmOpen(holder.qmKinds)}</p>
        )}
        {blocked && <p className="text-meta font-semibold text-oxide">{he.documents.qmBlockedNonAdmin}</p>}
        {needsReason && (
          <TextField label={he.documents.qmOverrideReason} value={reason} onChange={setReason} hint={he.documents.qmOverrideHint} required />
        )}
        {error && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {error}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <Button
            variant="danger"
            onClick={() => void submit()}
            disabled={isLoading || blocked || !qtyValid || (needsReason && reason.trim().length < 3)}
          >
            {isLoading ? he.returnItem.submitting : needsReason ? he.documents.qmOverrideAction : he.returnItem.confirm}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** True when crediting `qty` leaves nothing of this line on the soldier, stored units included. */
function stillWhole(s: HolderSignature, qty: number): boolean {
  return storedQty(s) === 0 && qty === s.quantity;
}
