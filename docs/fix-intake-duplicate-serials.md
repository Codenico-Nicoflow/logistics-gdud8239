# Fix: intake no longer swallows a מסד that already exists

## Problem
קליטת ציוד skipped any serial row whose מסד was already in stock, and the toast only said how many were *added*.
Three מסדים entered, "2 נוספו", no reason given. The same happened when a unit really was there (it had been in
repair without being written down, or מצבה had been lowered by quantity while its מסד stayed on the books).

## Behaviour
- `POST /intake/check` (read-only) returns the serial rows already counted in stock, with their status and holder.
  A מסד that was only written down (`in_stock = false`) is not a duplicate: arriving on a sheet makes it stock.
- The confirm dialog lists each duplicate with its state and a choice, default **דלג**:
  - **הוסף למצבה בלי מסד**: מצבה +1 through `moveAuthorizedQty`, no new מסד, one `INTAKE` line in `intake_records`.
  - **החזר לתקין** (only for a מסד that is בתיקון/תקול): status back to `OK`, מצבה untouched (the unit was already
    counted), a `FROM_REPAIR` line when it came out of repair.
- `POST /intake` takes `onDuplicate` per serial row (`skip` | `add_to_qty` | `restore`) and returns
  `serialsAddedToQty` / `serialsRestored` next to `serialsSkipped`. The toast reports all of them.
- The same serial twice on one sheet blocks the submit with a message naming it.

## Why not recount
מצבה still moves only by what the operator deliberately adds, never by counting מסדים (see CLAUDE.md invariant).
Adding to מצבה for a duplicate leaves the item on דרוש טיפול ("מצבה בלי מסדים") until the number is known, by design.
