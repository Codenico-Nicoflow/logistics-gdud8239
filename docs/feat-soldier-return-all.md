# זכה את כל הציוד per soldier, אפסנאות counts and the חיול rule

## Credit everything a soldier holds (חיילים screen)
- Each soldier who holds armory equipment has a **זכה את כל הציוד** button (card on a phone, link in the table row).
  Admin and logistics (with the armory ticked) may use it. It is one transaction that runs the same return as a single
  credit for every open signature (a movement per signature), minus units sitting in אפסון.
- The אפסנאות hold-back still applies: if אפסנאות has equipment on him the server answers `409 QM_OPEN_EQUIPMENT`;
  logistics is told to return it first, an admin may go on with a reason (`qmOverrideReason`).
- Admin only: tick soldiers (or "select all shown with equipment") and credit them together with one reason
  (`POST /signatures/return-soldiers`). Recorded as `ARMORY_RETURN_EVERYONE` in the security log.
- API: `POST /signatures/soldier/:soldierId/return-all` (admin, logistics), `POST /signatures/return-soldiers` (admin).

## אפסנאות ניפוק: its own counts
The soldier search is shared, but each world counts only its own equipment. The armory shows "מחזיק N פריטים"
(open signatures), אפסנאות shows "מחזיק N סוגי ציוד אפסנאות" (`qmKindsHeld`, filled by the soldiers controller only for
users in that world, and only while the module is on).

## אפסנאות ניפוק: same חיול rule as a weapon
Handing equipment over (any line that goes up on a non-opening form) needs a soldier who is מחויל for the running
תעסוקה, exactly like a weapon in the armory: no operational period, or not enlisted, is a 400. Taking equipment back
and opening balances never ask. The issue screen shows a "לא מחויל" tag and a notice, and blocks the hand-over step.
`GET /quartermaster/soldiers/:id/state` returns `enlistment: 'enlisted' | 'not-enlisted' | 'no-period'`.

Tests: `armory-return-soldier.e2e.spec.ts`, the gate in `quartermaster-forms.e2e.spec.ts`; the other אפסנאות specs
enlist their soldiers through `test/enlist.ts`.
