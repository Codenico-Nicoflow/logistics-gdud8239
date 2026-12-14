import { useState } from 'react';
import { useStoreItemMutation } from '../../lib/api';
import { apiErrorMessage, Button, Modal, TextField } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { SignerFields, type SignerValue } from './SignerFields';

/** What the dialog needs to know about a signature — works for a holders row or a flat signature. */
export type StorableSignature = {
  id: string;
  itemName: string;
  /** How many units are still free to store: signed minus what is already on the shelf. */
  quantity: number;
  serial: string | null;
};

/** Units of a signature already on the shelf; the rest can still be stored. */
export function storedQty(s: { ifsunRecords?: { quantity: number }[] }): number {
  return (s.ifsunRecords ?? []).reduce((n, r) => n + r.quantity, 0);
}

/**
 * אפסון of one or several signed items in one go: one signature covers the whole deposit, and every item becomes
 * its own record (each is collected, credited and documented separately later). The signatures are not touched:
 * the soldier keeps the responsibility, the armory just counts the items as present.
 */
export function StoreDialog({
  signatures,
  soldierName,
  onClose,
  onDone,
}: {
  signatures: StorableSignature[];
  soldierName: string;
  /** Leaving without storing (cancel, or back). */
  onClose: () => void;
  /** After storing; defaults to onClose. Opened from a picker, cancelling returns to it while storing ends it. */
  onDone?: () => void;
}) {
  const [store, { isLoading }] = useStoreItemMutation();
  const toast = useToast();
  const [notes, setNotes] = useState('');
  // A soldier may leave only some of what he holds, e.g. 2 of 3 מתפסים. A מסד item is always one unit.
  const canPickQty = (s: StorableSignature): boolean => s.serial === null && s.quantity > 1;
  const [qtys, setQtys] = useState<Record<string, string>>(() =>
    Object.fromEntries(signatures.map((s) => [s.id, String(s.quantity)])),
  );
  const qtyValid = signatures.every((s) => {
    if (!canPickQty(s)) return true;
    const n = Number(qtys[s.id]);
    return Number.isInteger(n) && n >= 1 && n <= s.quantity;
  });
  const [signer, setSigner] = useState<SignerValue>({
    signatureImage: null,
    signerName: undefined,
    valid: false,
  });
  const [error, setError] = useState<string | null>(null);
  // Items already stored by an earlier attempt of this same dialog: a retry after a failure must not store them twice.
  const [done, setDone] = useState<string[]>([]);

  async function submit(): Promise<void> {
    setError(null);
    if (!signer.signatureImage) return;
    const stored = [...done];
    for (const sig of signatures) {
      if (stored.includes(sig.id)) continue;
      const result = await store({
        signatureId: sig.id,
        signatureImage: signer.signatureImage,
        signerName: signer.signerName,
        ...(canPickQty(sig) ? { quantity: Number(qtys[sig.id]) } : {}),
        notes: notes.trim() || undefined,
      });
      if ('error' in result) {
        setDone(stored);
        setError(`${sig.itemName}: ${apiErrorMessage(result.error) ?? he.toast.failed}`);
        return;
      }
      stored.push(sig.id);
    }
    toast.success({
      title: he.ifsun.storeDone,
      detail: `${soldierName} · ${signatures.map((s) => s.itemName).join(', ')}`,
    });
    (onDone ?? onClose)();
  }

  const remaining = signatures.filter((s) => !done.includes(s.id));
  const several = signatures.length > 1;

  return (
    <Modal onClose={onClose} className="max-h-[92dvh] w-full max-w-md overflow-y-auto">
      <div className="space-y-3 px-5 py-5">
        <h2 className="text-lead font-semibold">{he.ifsun.storeTitle}</h2>
        <p className="text-meta text-ink-soft">
          {several
            ? he.ifsun.storeBodyMany(soldierName, signatures.map((s) => s.itemName).join(', '))
            : he.ifsun.storeBody(soldierName, signatures[0]?.itemName ?? '')}
        </p>
        {remaining.filter(canPickQty).map((s) => (
          <TextField
            key={s.id}
            label={several ? `${s.itemName} — ${he.ifsun.storeQty(s.quantity)}` : he.ifsun.storeQty(s.quantity)}
            type="number"
            inputMode="numeric"
            value={qtys[s.id] ?? ''}
            onChange={(v) => setQtys((q) => ({ ...q, [s.id]: v }))}
            required
          />
        ))}
        <SignerFields hint={he.ifsun.signStoreHint} disabled={isLoading} onChange={setSigner} />
        <TextField label={he.ifsun.notes} value={notes} onChange={setNotes} />
        {error && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {error}
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <Button onClick={() => void submit()} disabled={isLoading || !signer.valid || !qtyValid}>
            {he.ifsun.storeAction}
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={isLoading}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
