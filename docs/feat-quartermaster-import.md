# אפסנאות, step 7: import from the Excel workbook

A one-time move of the battalion's existing logistics workbook into the app: the catalog, מצבה, what each soldier holds
and the רס"פים. **Only the data is read.** The app never produces a workbook; after the import the work happens here.

## How the file is read

By what each sheet looks like, not what it is called (`import/parse-workbook.ts`, which knows nothing of the database):

- a sheet with a `שם החייל` and `מ.א` header is a **company tab**: a row per soldier, the columns after `הערות` are items
  (the `פריט חדש` placeholders are ignored), a quantity per cell;
- a sheet with `פריט` and `מצבה` is the **summary**: the catalog with its stock (a blank stock is unknown);
- a sheet with repeated `פריט | כמות | הערה` triples is the **רס"פים**: a block per company titled
  `פלוגה א · רס״פ אלון חגי`; a title with no name has none;
- anything else (the history, scratch sheets) is ignored.

Names are normalised (straight quotes, single spaces), since the sheet writes `קסדה ב'` and `קסדה ב׳` in different tabs.
A cell that is not a whole positive number is reported with its sheet and row, never guessed. The file must be an `.xlsx`
(zip magic checked), at most 8 MB, and a sheet is read to at most 3000 rows by 200 columns. It is read with `exceljs`,
admin only.

It was checked against the real workbook: 85 catalog rows, five company tabs (459 soldiers), seven רס"פ blocks, no
unreadable cells.

## The plan (`import/plan-import.ts`, pure and tested)

One plan feeds both the preview and the commit, and it only ever adds:

- **Items**: every item the file names is created with the summary's מצבה (an opening movement). An item that **already
  exists is never changed**. A new item whose stock is lower than what the file hands out is raised to cover it, with a warning.
  An item gets a grid column when it is a column in a company tab; unit equipment (רס"פים only) does not.
- **Order**: items keep the order the file has them in (the summary's rows, then anything only a company tab or the רס"פים
  list), written as each item's `sort_order`, instead of alphabetical, because the shelf is counted in the sheet's order.
  The catalog, the summary and count, the grid's columns and the issue picker all follow it. A re-import re-orders items
  that already exist (only their place, never their stock or settings), and an item added by hand goes to the end. An item
  already in the file's place is not counted; one that is not is, and **a re-import whose only effect is re-ordering is
  offered like any other** (the preview shows "פריטים שיסודרו מחדש" and the button is on), since otherwise a catalog imported
  before this existed could never be put in the file's order without wiping it.
- **Soldiers**: matched by personal number, otherwise by exact full name within the company when only one has it. One who
  is **not in the app is reported and not created** (שלישות adds soldiers); one who **already has any form is left alone**.
- **רס"פים**: each name in a block's title is matched to a soldier of that company (full name, or a first name only one
  soldier has) and named a רס"פ unless he already is one. A company with several writes them after one `רס״פ` joined by a
  comma, slash, plus or ampersand, or a `רס״פ` after each `·`. The block is one ledger for the company, so its equipment
  joins the list of the **first one found** (with a warning that it can be divided on a form). A name that cannot be found is
  reported; if none can, the block's equipment is not imported.
- **Company names**: a tab or block is matched to a company by name with a leading `פלוגה` ignored, so the sheet's
  `פלוגה א` and the app's `א` are the same company (the first real file stopped here: every tab was held back). Two
  companies in the app that read the same are both seen and block the import with that said, since the name cannot tell
  them apart; a tab that matches none lists the companies the app does have.
- **A רס"פ named by first name only** that fits several soldiers of the company is not guessed: the warning lists them
  (`מעיין לוי, מעיין שמיר`) so the file can name him in full.
- **Creating what the file has and the app lacks** (two options in the screen, both on by default, sent with the preview and
  again with the commit so that what is created is what was shown; the server default is off):
  - *Companies and stand-in רס"פים* (`createMissing`): the first real file left out 1,451 of the 1,875 units on the רס"פים
    sheet, because the רס"פ is written by first name only (`איתי`, `סלאח`), or by none (`רפואה`), or his company does not exist
    in the app (`רבנות`, `רפואה`), so there was no soldier to hold it. Now a missing company is created and, for a name that
    matches no soldier (or several: never guessed), or a block that names nobody, a **stand-in רס"פ** is created, called
    `<name> (רס"פ זמני)` (or `רס"פ <company>` when there is no name), carrying the block's equipment and named a רס"פ of the
    company. It is marked in its notes and renamed to the real person later; a re-import finds it again and makes no second one.
  - *Soldiers of a company tab who are not in the app* (`createSoldiers`): made from the name (first word first name, the rest
    last name), the personal number and the phone the sheet has, in their company, so their equipment counts too. Found by
    number next time, so a re-run makes none again. Review the list in the preview for one who is already in the app under a
    different spelling.
  - Companies are created for the רס"פים sheet only: a company **tab** the app lacks still blocks.
  - The preview has a "מה ייווצר" section listing every company, stand-in and soldier before anything is saved.
  - Checked against the real workbook: with both on, the import holds exactly the file's 2,837 units (the item the sheet calls
    115 comes to 115); without them 1,224.
- **Blocking**: a tab whose company the app does not have, or an existing item whose shelf cannot cover what the file hands
  out. Nothing is saved while anything blocks.

Because of those rules the import is **safe to run again** after fixing what it reported: items now exist, soldiers now have forms.

## Opening balance

What a soldier already held is recorded as a form of the new kind `OPENING`: **the one form nobody signed**. It has no
signature (a database check allows that for `OPENING` only), says so in its notes and on the printed sheet ("לא נחתם",
title "יתרת פתיחה"), and its movements are `ISSUE` with the reason `יתרת פתיחה`. The next real signed form supersedes it
like any other. Forms are written by the same code as every signed form (`QmFormsService.apply`), so the locks, the
shelf check and the holdings are identical.

## Commit

All in one transaction (180 s allowed, since it is hundreds of soldiers), or nothing. The workbook travels as the raw
request body (`useBodyParsers` gives that one path its own parser and an 8 MB limit, apart from the logo's).

`POST /quartermaster/import` previews; `POST /quartermaster/import?commit=true` imports. Admin only, behind the module and
the domain.

## Screen

אפסנאות → ייבוא מאקסל (admin): choose or drop the file, **בדיקה** shows the figures (new and existing items, soldiers to
import, skipped, not found, units), every note tagged *חוסם* or *שימו לב*, the רס"פים, the soldiers with what will happen to
each, and the items. **ייבוא** is offered only when nothing blocks and there is something to import, and asks for a
confirmation that says what will be created. Afterwards it links to the grid and the catalog.

## Not here

The armory hooks (next).
