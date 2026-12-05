# סדר הצגה של פריטי הנשקיה

The admin sets the order items are listed in, and **every list reads the same order**: the catalog, מסכם נשקיה,
ספירת נשקיה, חלוקה לפלוגות, the issue picker and the Excel files.

## How

- `items.sort_order` (migration `20261213100000_item_sort_order`). The migration numbers each battalion's existing items in
  the order they were shown until now (category, then name), step 10, so nothing moves when this ships.
- `common/item-order.ts` `ITEM_ORDER` was already the one `orderBy` every one of those queries used; it is now
  `sortOrder, category, name` (the last two only break a tie). No screen sorts items itself, so one change covers them all.
- `PUT /items/order` (admin): `{ ids }` is the whole list in its new order (inactive items too), or `{ reset: true }` for
  category then name. A list that is not exactly the battalion's items (someone added or deleted one meanwhile) is a 409 and
  nothing is changed; duplicates are a 400. Saved in one transaction.
- A new item is created at the end (`max + 10`).

## Screen

קטלוג פריטים → **סדר הצגה** (admin). Built for a phone: "העבר" picks an item up, "הנח כאן" slots appear between the rows,
▲▼ move one step, 44px targets. Nothing is saved until "שמירת הסדר"; "איפוס לפי קטגוריה ושם" asks first.

Tests: `test/item-order.e2e.spec.ts`, `features/catalog/ItemOrderDialog.test.tsx`.
