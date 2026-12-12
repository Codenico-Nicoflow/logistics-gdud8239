import type { HolderSignature } from '../../lib/types';
import { storedQty } from '../ifsun/StoreDialog';

/**
 * Names of the stored (אפסון) items an edit would drop, or cut below what is stored. The server takes the LAST
 * basket line for an item, so this does too: a second row of the same item decides the quantity, not the first.
 */
export function storedAtRisk(
  held: HolderSignature[],
  lines: { item: { id: string }; serial: string; quantity: number }[],
): string[] {
  return held
    .filter((sig) => {
      const line = [...lines].reverse().find((l) => l.item.id === sig.item.id && l.serial.trim() === (sig.itemInstance?.serial ?? ''));
      return storedQty(sig) > 0 && (line?.quantity ?? 0) < storedQty(sig);
    })
    .map((sig) => sig.item.name);
}
