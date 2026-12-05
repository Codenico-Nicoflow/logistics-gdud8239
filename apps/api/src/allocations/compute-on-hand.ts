import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = PrismaClient | Prisma.TransactionClient;

/**
 * בפועל — what's physically available to plan or sign out, as opposed to
 * מצבה (authorizedQty). Bulk items subtract the admin-typed yamahQty and
 * repairQty directly. Serialized items subtract yamahQty the same way, plus
 * every instance currently flagged IN_REPAIR — it's physically out of the
 * armory the same way a held signature already keeps that מסד off the
 * available list, just via status instead of a signature.
 *
 * Deliberately does NOT additionally subtract held or FAULTY/DISABLED
 * instances here — that's the existing (separate) behavior of this
 * calculation and out of scope for this change.
 */
export async function computeOnHand(
  tx: Tx,
  item: { id: string; isSerialized: boolean; authorizedQty: number; yamahQty: number; repairQty: number },
): Promise<number> {
  if (!item.isSerialized) {
    return item.authorizedQty - item.yamahQty - item.repairQty;
  }
  const inRepair = await tx.itemInstance.count({
    where: { itemId: item.id, status: 'IN_REPAIR', inStock: true },
  });
  return item.authorizedQty - item.yamahQty - inRepair;
}

/** What of an item's total is physically at the armory, and what is away: in ימ״ח or out for repair. */
export type Whereabouts = { onHandQty: number; yamahQty: number; repairQty: number };

/** Serial units out for repair per item, in one query, for the screens that list every item. */
export async function repairSerialsByItem(tx: Tx): Promise<Map<string, number>> {
  const rows = await tx.itemInstance.groupBy({ by: ['itemId'], where: { status: 'IN_REPAIR', inStock: true }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.itemId, r._count._all]));
}

/** The same בפועל as `computeOnHand`, from figures already read. */
export function whereabouts(
  item: { id: string; isSerialized: boolean; authorizedQty: number; yamahQty: number; repairQty: number },
  repairSerials: ReadonlyMap<string, number>,
): Whereabouts {
  const repairQty = item.isSerialized ? (repairSerials.get(item.id) ?? 0) : item.repairQty;
  return { onHandQty: item.authorizedQty - item.yamahQty - repairQty, yamahQty: item.yamahQty, repairQty };
}
