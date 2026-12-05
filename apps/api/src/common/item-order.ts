import type { Prisma } from '@prisma/client';

/**
 * The one order items appear in on every screen and sheet that lists them: the catalog, מסכם, ספירת נשקיה,
 * חלוקה לפלוגות, the issue picker and the Excel files. It is the order the admin set by hand (`sort_order`, changed on
 * the catalog's סדר הצגה screen), so every one of them reads the same. Category and name only break a tie, which is
 * how the list looked before the order could be set: the migration numbered the existing items in that order.
 */
export const ITEM_ORDER: Prisma.ItemOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { category: 'asc' },
  { name: 'asc' },
];
