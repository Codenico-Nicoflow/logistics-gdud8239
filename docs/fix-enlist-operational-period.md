# Fix: enlistment writes to the period the issue gate reads

**Problem.** Marking a soldier מחויל on חיילים saved the enlistment against the first `ACTIVE` service period, while
the roster, the ניפוק confirm step and the weapon gate all read the *operational* one (`ACTIVE` and running today,
`findOperationalServicePeriod`). With a second `ACTIVE` period planned ahead, the toggle landed on the wrong one: the
soldier looked מחויל, yet issuing a weapon was refused with "אינו מחויל לתקופת השרות הנוכחית".

**Fix.** `setEnlisted`, `enlistAllPreview` and `enlistAll` now use `findOperationalServicePeriod` too, so one rule
decides which period counts. With no running period they answer "אין תעסוקה מבצעית פעילה כעת".

**Test.** `soldiers-enlist-all.e2e.spec.ts` creates a future `ACTIVE` period first; it failed before the fix.

**Not touched.** `allocations.service.ts` still picks the first `ACTIVE` period for the company-allocation plan.
