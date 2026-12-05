# ייבוא נשקיה מאקסל (סנכרון עם גיליון צלמ)

Admin screen in the נשקיה hub (ניפוק · חתימות · אפסון · **ייבוא נשקיה**). Fills the armory from the `צלמ` sheet of the
battalion workbook (`דוח צלם עדכני`): who holds which weapon, optic or drone, with the מסד and the receipt number.
Small gear (מחסניות, מפסנים…) is not in the sheet and is added by hand afterwards as usual.

It is a **sync, not a one-time load**: uploading a newer file later makes the armory match it, for the items the file covers.

## How the file is read (`armory-import/parse-sheet.ts`)

The sheet is found by its header row (`סוג · מסד · שם · שם משפחה`, optional `פלוגה · טלפון · מ.א. · קבלה · הערה`), the tab
called `צלמ` first. Empty rows are skipped; at most 20,000 rows; `.xlsx` only (zip magic checked), 8 MB.

**The file is read row by row, never loaded whole.** The battalion's צלמ tab is formatted down to a million empty rows (65 MB
of XML in a 3 MB file). Loading the workbook with `ExcelJS` needed about 850 MB and crashed the 512 MB Render instance
(`JavaScript heap out of memory`). `armory-import/xlsx-rows.ts` is a small reader of our own: it takes only the sheet names and
cell text, unpacks a chunk at a time, drops rows that are only formatting, and reads only the צלמ tab. On the real file it
parses the same rows as the library did, in under half a second with a heap peak of about 25 MB, and it works under a 64 MB heap.

## What a sync does (`armory-import/plan-sync.ts`, pure and unit-tested)

For every soldier (matched by מ.א., else by full name inside the company when only one has it) and every item in scope:

| File says | Armory holds | Result |
|---|---|---|
| a מסד for him | nothing | issue (a מסד the register lacks is created, מצבה follows the count) |
| a מסד for him | the same | nothing; the receipt number is updated if the file has a different one |
| nothing | a מסד of his | **credit** (RETURN movement, history kept) |
| the מסד, but for another soldier | it is on soldier X | credit from X, then issue to him (a transfer) |
| N units of a bulk item (M5, מפרו…) | M | issue N−M, or credit M−N |
| a מסד item with no מסד | nothing | issue one flagged unit per row ("דרוש טיפול", `import_issues`) |

**Scope** is what keeps small gear safe: the file is the truth only for items it names, plus items an earlier import handed
out (so an item that vanishes from the file entirely is still credited). Anything else, like the מחסניות added by hand, is untouched.

**Protected, never credited by a sync:** units in אפסון, and signatures made in the app after the last import (the app's own
work). They stay and are listed as warnings.

**A serial listed for two different soldiers** cannot be on both (a מסד has one holder), but both are still recorded as holding
the item, so the count matches the file: each gets a flagged unit **without** the מסד, and a דרוש טיפול card asks who really has
it (see `docs/feat-needs-attention.md`). A soldier who already holds that מסד in the app keeps it; only the others get the
unit without one. (The same soldier twice is just a duplicate row, counted once.)

A soldier has **one open signature without a מסד per item** (a database rule), so several such units are one signature with a
quantity, and a unit that later gets a מסד is split off it.

**A row with no מ.א. is matched to the מ.א. the file gives the same name in the same company elsewhere** (only when that name
has exactly one number), so a soldier who is created from the file is created once, not once with a number and once without.

**A receipt number is unique inside a company** (a database rule on soldiers). A soldier created from the file gets the file's
number only while it is free; otherwise he is created without one, with a warning (the equipment still records it). Only a
preview that went stale asks to preview again; any other refusal is shown as the server wrote it, naming the rule that was broken.

Not touched: unknown item names (listed, with their row count, to add as an alias in מיפוי שמות and upload again), soldiers the
app lacks when "ליצור חיילים" is off (listed), a מסד marked broken, a מסד held by a protected signature (warning).
A file where more than 30% of the rows name unknown items is blocked as "probably the wrong file".

## Bullet-proofing

- **Preview first, and the commit is tied to it.** The preview returns a fingerprint of everything the commit would write;
  the commit refuses without it and **re-plans inside the transaction**, refusing (409) if the plan changed since the preview
  (someone signed or credited in between). What is applied is exactly what was shown.
- **Large credit needs a typed word.** If the sync would credit ≥20 units and over 20% of what the file's items hold, the server
  requires `confirm=סנכרון` (and the screen asks for it): that is what a partial or wrong file looks like.
- **One transaction.** Everything or nothing. A unique-index race on a מסד becomes a clear 409.
- **Backup first.** A `pre_import` snapshot is written before the first change; if it cannot be written, nothing is imported.
- **Same history as by hand.** Issues and credits write `movements` rows through the same code as the ניפוק and זיכוי screens
  (notes `ייבוא מאקסל` / `סנכרון מאקסל`), plus an `ImportLog` row and an `ARMORY_IMPORT_SYNC` security event.
  A credit of a soldier's last armory item while אפסנאות still holds equipment on him goes through the existing override,
  recorded as `QM_RETURN_OVERRIDE`.
- **Idempotent.** The same file twice changes nothing. Admin only, `@RequireDomain('armory')`, own battalion by RLS.

## Files

API: `apps/api/src/armory-import/` (`parse-sheet`, `plan-sync` + spec, service, controller, module), raw-body parser in
`common/body-parsers.ts`, `returnInTx` takes an optional override reason, new security event. E2E: `test/armory-import.e2e.spec.ts`.
Web: `features/armory-import/ArmoryImportPage.tsx` (+ test), tab `armoryImport` in `navConfig.ts`, strings in `he.armoryImport`.

The old `prisma/import-excel.ts` CLI (wipe and replace) is left as is; this screen replaces its use on a live battalion.
