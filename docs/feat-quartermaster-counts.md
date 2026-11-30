# אפסנאות, step 6: מסכם וספירה

The spreadsheet's מסכם tab and its history, as one screen. Builds on `docs/feat-quartermaster-catalog.md` and the grid
(`docs/feat-quartermaster-grid.md`).

## The summary

Per item: מצבה, what each company holds (soldiers and its רס"פ), the total held, and the last count with its date. (The
sheet's "on the shelf according to the books" figure is not shown; the gap below still uses it.) An item that is switched off and has nothing left anywhere is
history only, so it is left out.

## Counting

The yellow column of the sheet becomes a **count that is saved with a history**. Type what was found on the shelf; the gap
shows at once: **`gap = counted + held − stock`**, negative is missing and positive is a surplus (the sheet's formula).
Counting part of the shelf is a count. Each line may carry a note, and the count a remark.

- **A count never moves the stock.** A gap is put right with a קליטה or a גריעה (with its reason), so every correction
  has its own record. The guide says so.
- **Append-only** (trigger), like the movements: a wrong count is followed by another, not edited.
- Each saved line **snapshots** מצבה and what soldiers held at that moment, so the recorded gap stays true however the
  stock moves afterwards. A database check holds `gap` to the formula, so a line can never say something else.
- The history lists counts newest first (who, when, how many items, how many with a gap) and opens one with all its lines.

## Keeping a count in progress

Counting a shelf takes a while and phones ring. An unsaved count (figures, notes, remark) is kept in the device's local
storage under the signed-in person and restored the next time, and cleared on save or "נקה".

## Phone and desk

A phone gets a card per item with the three figures that matter, a large numeric field and, once something is typed, the
gap and a note field; a desk gets the sheet's table with a column per company, the yellow field and the notes. The
action bar sticks to the bottom with the running tally ("N פריטים נספרו · M פערים").

## API

`GET /quartermaster/summary`, `POST /quartermaster/counts`, `GET /quartermaster/counts`, `GET /quartermaster/counts/:id`.
Same three gates as the rest of אפסנאות.

## Not here

A printed count sheet (the armory's has signatures and shifts; this is a working count), the Excel import and the armory
hooks (next).
