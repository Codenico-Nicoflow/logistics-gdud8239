import { useMemo, useState } from 'react';
import { useIssueBundleQuery, useReturnItemMutation, useReturnManyMutation } from '../../lib/api';
import { apiErrorMessage, Button, Checkbox, Modal, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { storedQty } from '../ifsun/StoreDialog';
import { he } from '../../i18n/he';
import type { HolderSignature, IssueBundleLine, SignatureHolder } from '../../lib/types';

/** Units of a signature that can be credited here: stored ones are credited from the אפסון screen, which closes their record too. */
export const returnableQty = (s: HolderSignature): number => s.quantity - storedQty(s);

export type KitCompanion = { itemId: string; name: string; quantity: number; lines: { id: string; quantity?: number }[] };

/**
 * The kit pieces this soldier still holds for the item being credited (M-4 → מחסניות, רצועה…), sized by the kit
 * (its quantity × how many of the main item come back), capped at what he really holds. Nothing links a signed line
 * to the kit it was issued with, so this reads the kit as it is defined now and the soldier's own lines.
 */
export function kitCompanions(
  held: HolderSignature[],
  main: HolderSignature,
  bundle: IssueBundleLine[],
  mainQty: number,
): KitCompanion[] {
  const out: KitCompanion[] = [];
  for (const piece of bundle) {
    if (piece.item.id === main.item.id) continue;
    let need = piece.quantity * mainQty;
    const lines: KitCompanion['lines'] = [];
    for (const sig of held) {
      if (need <= 0) break;
      if (sig.id === main.id || sig.item.id !== piece.item.id) continue;
      const take = Math.min(need, returnableQty(sig));
      if (take < 1) continue;
      // A מסד line is always whole; a bulk line carries the quantity.
      lines.push(sig.itemInstance ? { id: sig.id } : { id: sig.id, quantity: take });
      need -= take;
    }
    const quantity = lines.reduce((n, l) => n + (l.quantity ?? 1), 0);
    if (lines.length > 0) out.push({ itemId: piece.item.id, name: piece.item.name, quantity, lines });
  }
  return out;
}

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
  const [returnItem, { isLoading: single }] = useReturnItemMutation();
  const [returnMany, { isLoading: many }] = useReturnManyMutation();
  const isLoading = single || many;
  const toast = useToast();
  const max = returnableQty(signature);
  const canPickQty = signature.itemInstance === null && max > 1;
  const [qty, setQty] = useState(String(max));
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const n = Number(qty);
  const bundle = useIssueBundleQuery(signature.item.name);
  const qtyValid = !canPickQty || (Number.isInteger(n) && n >= 1 && n <= max);
  const mainQty = canPickQty ? (Number.isInteger(n) && n > 0 ? n : 1) : max;
  const companions = useMemo(
    () => kitCompanions(holder.signatures, signature, bundle.data ?? [], mainQty),
    [holder.signatures, signature, bundle.data, mainQty],
  );
  // Ticked by default (they usually go back together); a piece the soldier keeps is unticked.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const chosen = companions.filter((c) => !skipped.has(c.itemId));
  const toggle = (itemId: string, on: boolean): void =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (on) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  // Same hold-back as "זכה הכל": the last armory items cannot go while אפסנאות still holds equipment on his name.
  // Only crediting every line whole clears him; a partial return or a line with stored units leaves him something.
  const going = new Map<string, number>([
    [signature.id, canPickQty ? n : max],
    ...chosen.flatMap((c) => c.lines.map((l): [string, number] => [l.id, l.quantity ?? 1])),
  ]);
  const clearsHim = holder.signatures.every((s) => {
    const qty = going.get(s.id);
    return qty !== undefined && stillWhole(s, qty);
  });
  const heldByQm = holder.qmKinds > 0 && clearsHim;
  const needsReason = heldByQm && isAdmin;
  const blocked = heldByQm && !isAdmin;

  async function submit(): Promise<void> {
    setError(null);
    const note = notes.trim() ? { notes: notes.trim() } : {};
    const override = needsReason ? { qmOverrideReason: reason.trim() } : {};
    const result =
      chosen.length > 0
        ? await returnMany({
            lines: [{ id: signature.id, ...(canPickQty ? { quantity: n } : {}) }, ...chosen.flatMap((c) => c.lines)],
            ...note,
            ...override,
          })
        : await returnItem({ id: signature.id, ...(canPickQty ? { quantity: n } : {}), ...note, ...override });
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
        {companions.length > 0 && (
          <fieldset className="space-y-1 rounded-ctl border border-rule px-3 py-2">
            <legend className="px-1 text-meta font-semibold text-graphite">{he.documents.kitTitle}</legend>
            <p className="text-meta text-graphite">{he.documents.kitHint}</p>
            {companions.map((c) => (
              <Checkbox
                key={c.itemId}
                checked={!skipped.has(c.itemId)}
                onChange={(on) => toggle(c.itemId, on)}
                label={c.quantity > 1 ? `${c.name} ×${c.quantity}` : c.name}
              />
            ))}
          </fieldset>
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
            {isLoading ? he.returnItem.submitting : needsReason ? he.documents.qmOverrideAction : chosen.length > 0 ? he.documents.returnAndKit(chosen.length + 1) : he.returnItem.confirm}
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
