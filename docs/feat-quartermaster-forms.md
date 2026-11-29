# אפסנאות, step 3: signed forms, holdings and the printed sheet (API)

Builds on the catalog (`docs/feat-quartermaster-catalog.md`). Adds what a soldier holds and the signed form that says
so. The screen that drives it is the next step; this one is the engine and its proof.

## One action for issue, change and return

A form states **everything the soldier holds after he signs it**, not a change on top. So giving him equipment,
changing what he has and taking it all back are the same action: sign the new list.

- `planForm(current, target)` (pure, unit-tested) works out the kind: `ISSUE` when he held nothing, `RETURN` when the new
  list is empty, `UPDATE` otherwise, plus the per-item difference. Nothing different means nothing to sign (400).
- The new form **supersedes** the previous one (`supersedes_form_id`, unique, so a form is replaced at most once). The
  old form is never edited.
- Only the **difference** is written to the history as `ISSUE` / `RETURN` movements, each tied to the soldier and the
  form (a database check refuses one without them). They do not move מצבה: the unit still owns what a soldier holds.
- `qm_holdings` is rewritten for the soldier in the same transaction, so the grid and the availability check read rows
  instead of unpacking forms. A test confirms holdings equal the lines of his latest form.

## Availability and races

An increase must fit on the shelf: `מצבה − what soldiers hold`. The soldier's row and the items' rows are locked first
(a no-op write, since raw SQL is banned here; items in id order so two forms cannot wait on each other), so two clerks
issuing the last unit cannot both succeed, and two changes for one soldier at once cannot leave two live forms.
The same rule now guards **write-off**: only what is on the shelf can leave, so a held item is returned first.
`GET items` also reports `heldQty` and `availableQty`.

## The evidence

`qm_forms` and `qm_form_lines` are append-only (trigger), every detail is a snapshot (soldier, company code, unit,
item name, issuer), and the soldier's drawn signature is checked for shape (PNG data URL, size-capped) before it is
stored. Numbering is its own per-battalion run (`qm_form_counters`, created on a battalion's first form) and does not
touch the armory's 1008 numbers.

## Receipt number

`מס קבלה` is typed on the form. When left out it defaults to the soldier's **armory** number (the one on his shelf
note), and the state endpoint suggests it. It is **never written back** to the soldier, so אפסנאות cannot change an
armory note, and it is not subject to the armory's one-number-per-company rule.

## API (`/quartermaster`, same three gates as the catalog; admin and logistics may sign)

| Route | |
|---|---|
| `GET soldiers/:id/state` | what he holds, the live form, suggested receipt number, whether he also holds armory equipment |
| `POST forms` | sign a form (the whole list; empty list = return everything) |
| `GET forms?soldierId`, `GET forms/:id` | history (the list omits the heavy signature) |
| `GET forms/:id/print` | the printable sheet |

## The sheet

The 1008's own renderer, reused (same layout, pagination to extra pages, header box, signature slot), now taking its
title and declaration as a parameter. The armory's defaults are unchanged. אפסנאות prints "שובר ציוד אפסנאות", with
"· עדכון" or "· החזרה" and a declaration that matches what the form did.

## Not here

The screen (next step), a header-only correction of the receipt number / notes (the armory has one; not needed yet),
the soldiers grid and רס"פים, ספירה, the Excel import, and the hooks into the armory.
