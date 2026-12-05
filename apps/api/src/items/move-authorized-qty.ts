import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = PrismaClient | Prisma.TransactionClient;

/**
 * מצבה of a serial item moves only when someone deliberately adds or removes stock (קליטה, הוספת מסד, הסרת מסד, "הוסף
 * למצבה"), and then by exactly what was added or removed. It is never recounted from the register: the register also
 * holds מסדים that are only written down (a soldier holds them), and some items carry a number typed before their מסדים
 * were registered, which a recount would silently overwrite. Bulk items are untouched: their number is typed.
 */
export async function moveAuthorizedQty(tx: Tx, itemId: string, delta: number): Promise<void> {
  if (delta === 0) return;
  await tx.item.updateMany({
    where: { id: itemId, isSerialized: true, ...(delta < 0 ? { authorizedQty: { gte: -delta } } : {}) },
    data: { authorizedQty: { increment: delta } },
  });
}
