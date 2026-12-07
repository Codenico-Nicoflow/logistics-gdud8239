# Default quantity in the basket + RTK cache invalidation

## 1. Default quantity per item (5 מחסניות, 3 מתפסים)

`items.default_qty` already existed and the basket already starts a row at it (`BasketStep`), but nothing could set it
(only the seed did). Now:

- `defaultQty` (1–99) is accepted by `POST/PATCH /items`. Only an item with **no מסד required** may have more than 1 (a
  מסד names one unit); making an item serialized resets it to 1.
- On **ערכות** (admin) picking a plain item shows a "כמות בניפוק" panel above its kit: type the number, "שמירת כמות".
  The item list tags items whose default is above 1 (`×5`). The operator can still change the quantity in the basket.
- This is separate from a kit: a kit says what *else* comes with an item; the default says how many of *this* item.
  Adding a מחסנית alone now starts at 5; adding an M-4 still brings its kit lines at their kit quantity.

## 2. Stale screens after a change

`apps/web/src/lib/api.ts` named the tags to invalidate by hand per mutation, and many were incomplete (an issue did not
refresh מסכם, the count sheet or the company allocation; editing an item did not refresh מסכם; erasing a soldier left
אפסנאות grids, and so on).

- Mutations now name the **kind of change** with shared groups: `HOLDINGS_CHANGED` (issue, return, 1008, import),
  `STOCK_CHANGED` (קליטה, מסדים, repair), `CATALOG_CHANGED` (item edit/reorder/delete), `SOLDIER_CHANGED`,
  `SOLDIER_ERASED`, `IFSUN_CHANGED`, `STRUCTURE_CHANGED` (companies, periods, modules). A new screen that reads a tag is
  refreshed by every mutation that can move its numbers.
- Also fixed: editing a user refreshes `me` (a changed role/access shows without a reload); count mutations refresh
  מסכם (it shows signed counts); an אפסנאות form or reset refreshes soldiers.
- `refetchOnFocus` / `refetchOnReconnect`: two people work at once (נשקיה and אפסנאות on separate phones), so coming back
  to the tab reloads what is on screen.
- Because screens now reload more often, two that copied server data into editable state no longer lose typing: מסכם
  keeps rows being edited across a reload, and the count sheet's signer fields reload only when the signers change.

Tests: `cacheInvalidation.test.ts` (an open query refetches after a mutation), `KitsPage.test.tsx`,
`test/item-default-qty.e2e.spec.ts`.
