# חייל את כולם, אפסנאות counts and the חיול rule

## חיילים screen: enlisting (חיול)
- **חייל את כולם** (admin only, armory): marks every active soldier מחויל for the active תקופת שרות in one step. It
  shows how many will be enlisted first and asks one confirmation; it is idempotent and each soldier can still be
  un-enlisted on his own. `GET /soldiers/enlist-all/preview`, `POST /soldiers/enlist-all`.
- A **logistics** user may now enlist or un-enlist a soldier one at a time (the per-soldier switch, which the server
  already allowed through `soldiers` WRITE for logistics); bulk stays admin only.

## אפסנאות ניפוק: its own counts
The soldier search is shared, but each world counts only its own equipment. The armory shows "מחזיק N פריטים"
(open signatures), אפסנאות shows "מחזיק N סוגי ציוד אפסנאות" (`qmKindsHeld`, filled by the soldiers controller only for
users in that world, and only while the module is on).

## אפסנאות ניפוק: same חיול rule as a weapon
Handing equipment over (any line that goes up on a non-opening form) needs a soldier who is מחויל for the running
תעסוקה, exactly like a weapon in the armory: no operational period, or not enlisted, is a 400. Taking equipment back
and opening balances never ask. The issue screen shows a "לא מחויל" tag and a notice, and blocks the hand-over step.
`GET /quartermaster/soldiers/:id/state` returns `enlistment: 'enlisted' | 'not-enlisted' | 'no-period'`.

Tests: `soldiers-enlist-all.e2e.spec.ts`, the gate in `quartermaster-forms.e2e.spec.ts`; the other אפסנאות specs
enlist their soldiers through `test/enlist.ts`.
