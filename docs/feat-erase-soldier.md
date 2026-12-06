# Erasing a soldier with his history, and enlistment for both worlds

## Erase a soldier (admin)

A soldier with history (signatures, movements, 1008 forms, אפסון, אפסנאות records) could not be deleted: the history
tables are append-only and refer to him. The admin's delete now handles it:

- The dialog asks `GET /soldiers/:id/erase-preview` and lists what will go (forms, movements, signatures, stored
  records, אפסנאות forms and movements). With history, the admin must type **מחק לצמיתות**.
- `POST /soldiers/:id/erase` calls the database function `erase_soldier(id)`. It is the second door through the
  append-only guards (after `qm_reset_battalion_data`), built the same way: a flag set inside a `SECURITY DEFINER`
  function plus effective user ≠ session user, so the app role cannot use the flag on its own. Everywhere else the guards
  still refuse every UPDATE and DELETE; no raw delete exists in the app code.
- Refused (409) while he still holds equipment (open signature or אפסנאות holding): erasing the record would make the
  equipment vanish from the books instead of coming back.
- Recorded as `SOLDIER_ERASED` in the security log (name and counts).
- Not an admin? The old delete stays (no history only); others deactivate instead.

This deliberately weakens "history is never lost" for one deliberate, typed, logged action.

## Enlistment (מחויל) for both worlds

Changing one soldier's מחויל status was armory-only. It is the battalion's, so a logistics user of either world can
change a single soldier (`PATCH /soldiers/:id/enlistment` no longer requires the armory domain; the column shows for
both). "חייל את כולם" stays admin only.
