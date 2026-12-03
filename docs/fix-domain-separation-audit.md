# Audit: nothing crosses between נשקיה and אפסנאות

Every API controller and every screen was checked for what a user who works in only one world can see.

Found and closed:
- **Service periods / weapon allocation / entitlement / issue bundle** (`AllocationsController`) had no domain gate, so a
  quartermaster-only logistics user could read them. Now `@RequireDomain('armory')` (narrows logistics only; SAMGAD,
  COMPANY_CMDR, SHLISHUT keep their own permission rules). The two nav tabs carry `domain: 'armory'`.
- **Soldiers**: the roster is shared, but `openSignatureCount`, `isEnlisted`, the soldier's open `signatures` and the
  `withOpenSignatures`/`holding` filters are armory facts. For a user without the armory they are zeroed/ignored on
  list, detail and check-duplicates; `PATCH /soldiers/:id/enlistment` is armory-only. The soldiers screen hides the
  מחויל column and the "holds equipment" filter for them.
- **מדריך**: topics about a screen of the other world are not shown (nor the typical-day strip entries).

Locked in by tests: a sweep that fails when a new screen has no `domain` and is not on the neutral list
(soldiers, attendance, help, security); API checks that a quartermaster-only user gets 403 on the armory controllers
and no armory data from the shared soldiers routes.

Known, by design (decided earlier): the אפסנאות issue screen tells a quartermaster user a soldier also holds armory
equipment (a count, no items), and an armory return warns about open אפסנאות; the soldier's armory receipt number is the
default for the אפסנאות form.
