import type { Prisma } from '@prisma/client';
import { stockFrom } from './stock';

/**
 * Recalculates an item's מצבה from its movements and stores it. Called inside the transaction that wrote the
 * movement, so a movement that fails to save leaves the number untouched and one that saves always moves it.
 */
export async function syncStockQty(tx: Prisma.TransactionClient, itemId: string): Promise<number> {
  const movements = await tx.qmMovement.findMany({ where: { itemId }, select: { kind: true, quantity: true } });
  const stockQty = stockFrom(movements);
  await tx.qmItem.update({ where: { id: itemId }, data: { stockQty } });
  return stockQty;
}
