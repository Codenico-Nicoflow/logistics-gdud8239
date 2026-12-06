# Fixes from the first batch of user reports

Seven reports from a user in the field, handled together.

## 1. A soldier loaded from Excel could not be edited

The only way to change what a soldier holds is "ערוך פריטים וחתום מחדש" on חתימות, and it was offered only when the
soldier had a 1008 form. An Excel import records holdings with no form, so the button was missing and the ניפוק
screen sent the person to חתימות to find nothing to click.

- `POST /api/issue-forms/soldier/:soldierId/reissue` does the same edit with no original form; it signs his first 1008
  (`supersedesFormId` null). `IssueFormsService#reissue` now takes a nullable original.
- The editor is seeded from **what he holds now**, not from the old form's lines. A form that predates an import
  would otherwise hide the imported lines.
- Whatever the new lines leave out is returned, whether or not an old form listed it: the operator saw it on screen.
  Stored (אפסון) items still block the edit, as before.

## 2. Soldier search showed only 8 results

`SoldierSearch` asked for `take: 8`. It asks for 200 now, so every "דניאל" is listed. The אפסון soldier search takes
200 too (was 20).

## 3. The clear button moved the search button

`SearchField` drew a "נקה" button beside the field as soon as something was typed, pushing "חפש" aside. The clear
control is now an ✕ inside the field; the search button never changes place.

## 4. The keyboard covered the item picker on a phone

iOS floats the keyboard over the page without resizing it. A first attempt tracked `visualViewport` and resized the
sheet live; on a real phone it lagged and pushed the search field out of view, so it was dropped. Dialogs with a text
field (the item picker, the אפסון picker) now use `<Modal anchor="top">` and a fixed height that fits above the
keyboard: the field and the list stay on screen and the list scrolls inside.

## 5. No way to clear the item search

The item picker in the basket gets the same ✕ inside the field (the other item searches use `SearchField`).

## 6. אפסון took one item at a time

אפסון ← חדש now ticks several items of the soldier and signs once. Each item is still its own record (they are
collected, credited and documented separately). If one fails, the ones already stored are not stored again on retry.

## 7. A plain item could not carry a מסד

The optional "+ הוסף מסד" existed only for weapons and optics. It is now offered on every item that does not require
a מסד, on ניפוק and in the edit above. Another row of the same plain item is allowed while the existing row carries a
מסד; two rows with none are refused (they would be one signature). The intake screen already offered a single מסד
for bulk items.

A מסד the register has not seen, entered on a form, is now written as `inStock: false` (it was `true` on the form
paths): issuing never raises מצבה.

אפסנאות (`qm_*`) has no serial numbers by design and is unchanged.

## Follow-up: dialogs lock the page behind them

On a phone the item list inside a dialog did not scroll; the page behind it did. `Modal` now pins the body
(`position: fixed`, scroll position restored on close, counted for stacked dialogs), and the lists inside the two search
dialogs use `overscroll-contain touch-pan-y`.

## Follow-up 2: iOS Safari and `backdrop-filter`

A list inside a dialog stopped scrolling (and lagged) on iPhone because its ancestors carried a `backdrop-filter`, and
the dialog panel was a second, outer scroller. On a phone the blur is now off (backdrop and panel; kept from `sm:` up),
the animation no longer holds its end state (`backwards`, not `both`, so no permanent transformed layer), and the
two search dialogs use `<Modal scroll={false}>` so the list is the only scroller.
