# דרוש טיפול

One screen, in the נשקיה hub (ניפוק · חתימות · אפסון · **דרוש טיפול** · ייבוא נשקיה), for everything an Excel import
could not settle by itself. Nothing here blocks work: an import never refuses because of it, it leaves the item here and
carries on, and each item has the action that settles it in place.

## What is on it

| Kind | Where it comes from | Action on the card |
|---|---|---|
| **חסר מסד** | read live: an open signature of an item that requires a מסד (`is_serialized`) and has none | type the מסד → `POST /attention/serial`: the existing signature gets the מסד (nothing is issued again, מצבה follows the count of מסדים). A signature of several units gives one unit to a signature of its own. A מסד another soldier holds is refused naming him |
| **שורה בלי פריט** | stored (`import_issues`): a row whose `סוג` is empty or not in the catalog, for a soldier the file names | pick the item → `POST /attention/issues/:id/assign`: signed to the soldier with the מסד and receipt the row had (an ISSUE movement, note `טיפול בדרוש טיפול`). Or dismiss the row |
| **מסד כפול** | stored: one מסד the file lists for two or more soldiers. Each is recorded as holding the item **without** the מסד (so the count matches the file) and also shows under חסר מסד | tap the soldier who really holds it (his unit gets the מסד; the others keep theirs, still missing one), or "אף אחד, בינתיים" (all stay without) → `POST /attention/conflicts/resolve` |
| **חסר מ.א.** | read live: an active soldier with no personal number | type it (the normal soldier update) |

The live kinds clear themselves the moment the data is fixed anywhere (in the catalog, the soldiers screen, a hand issue).
An item that does **not** require a מסד never appears as missing one: to make a מסד optional for an item (it may have one,
but need not), untick "דורש מסד" in the catalog; a מסד in the file is still recorded for it.

## How the import feeds it

- The preview says how many items will go to דרוש טיפול (`plan.review`) and the screen links there afterwards.
- A re-upload **does not raise the same thing twice** and **does not bring back what a person settled**: a problem is identified
  by kind, soldier, item, מסד and the row's text (not its row number, which moves when the file is edited). One already open
  stays as it is; one the file no longer has is closed ("תוקן בקובץ שהועלה"); one already settled is never raised again.
- A soldier who appears only on a row with no item type is still created (if "ליצור חיילים" is on), so the row can be given an item later.

## Audit

Settled items keep `resolved_at`, `resolved_by_user_id` and a short `resolution` sentence (`import_issues`, migration
`20261214100000_attention_issue_fields`); issuing through דרוש טיפול writes the same `movements` row a hand issue does; every fix
writes an `ARMORY_ATTENTION_FIX` security event. Adding a מסד to an existing signature changes the signature (not an
append-only table) and is recorded in the security log and on the resolved issue.

## Screen

Mobile-first: tiles with the count per kind (tap one to see only it; a kind with none is disabled), search by name, item or
מסד, a company filter, a card per item with its action inline (Enter submits; a server refusal shows under the field),
staggered entry, and an "הכל מטופל" state when nothing is left. Admin and logistics (armory world).

Tests: `test/attention.e2e.spec.ts` (8), `test/armory-import.e2e.spec.ts`, `src/armory-import/plan-sync.spec.ts`,
`features/attention/AttentionPage.test.tsx` (8).
