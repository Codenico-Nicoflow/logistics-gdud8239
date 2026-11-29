# אפסנאות, step 8: the two hooks into the armory

אפסנאות is kept apart from the armory on purpose (own catalog, forms and history). These are the only two places they touch,
and both are read-only from the armory's side: it learns that a soldier is not clear, never what is in אפסנאות's books.

## The receipt number

Since step 4 the אפסנאות form suggests the soldier's armory receipt number (`soldier.receiptNo`, the number on his shelf
note) and never writes one back. Nothing more was needed on the armory's side.

## The return that would leave a soldier clear

The rule: **a soldier may hand back a weapon or part of his equipment, but may not be left clear in the armory while אפסנאות
still has equipment on his name.**

- Only the **last thing out** is held back. A partial return of a quantity, or a return while another signature is still
  open, goes through as always (`wouldClearArmory`). It is enforced in the one place every armory return passes
  (`SignaturesService.applyReturn`), so it covers the חתימות screen's single and "return all" returns and the אפסון credit.
  A 1008 re-issue cannot empty a soldier (a form needs a line), so it is untouched.
- The refusal is `409` with `code: 'QM_OPEN_EQUIPMENT'`, the number of kinds held and a message that sends the person to
  אפסנאות first. Nothing is saved.
- **Admin only override**: `qmOverrideReason` (3 to 300 characters) on the return. It is ignored when nothing is holding
  the return back, refused (`403`) for anyone but an admin, and when used it is written into the **movement's notes**
  ("עקיפת חסימת אפסנאות …") and into the security log (`QM_RETURN_OVERRIDE`).
- **With אפסנאות off, the armory behaves exactly as it did.** The helper asks `ModulesService` first and answers nothing
  while the module is off.

## The warning

`GET /signatures/holders` now carries `qmKinds` per soldier: how many kinds he holds in אפסנאות, `0` while it is off. The
חתימות screen shows a yellow note on him all the time, not only at the moment of return, so the person at the counter knows
before anything is handed back. **"זכה הכל"** says so before it starts instead of stopping one item short: for a logistics
user it is disabled with the reason; for an admin it asks for the reason, which goes with every return of the batch (the
server only uses it for the last one). An אפסון credit that would leave him clear is refused with the same message; the
override is on the return-all path, not on the אפסון credit.

## Tests

`quartermaster-armory-hooks.e2e`: the figure on the list and what it never reveals, a clear soldier returned in full,
the held-back return, partial and non-last returns allowed, the אפסון credit held back with nothing moved, the override
(admin only, needs a reason, lands in the movement and the log, not recorded when unneeded), and the module off.
