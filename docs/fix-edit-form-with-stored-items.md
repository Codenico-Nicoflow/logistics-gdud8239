# Editing a soldier's form while he has something in אפסון

## Problem
`IssueFormsService.reissue` refused any edit when the soldier had a STORED אפסון record, so a soldier with one
stored item could not get another item added or removed.

## Change
The blanket check is replaced by a per-signature one, inside the transaction: the edit may add, drop or change
anything he holds **except** units that are stored. A stored signature that the new lines leave out, or reduce
below its stored quantity, answers 409 naming the item and sending the operator to the אפסון screen. The
transaction rolls back, so nothing is half-applied.

## Why
A stored unit sits on the armory shelf under its own record. Closing or shrinking its signature would orphan
that record and put the nightly ספירה off by one. Everything else is unrelated to it.

## Tests
`test/ifsun.e2e.spec.ts`: other gear added then removed with a stored unit kept; dropping the stored item is 409
and changes nothing.

## Dropping a stored item, with confirmation
An edit that removes (or reduces below the stored quantity) a stored item is no longer simply refused. The editor
detects it, asks "are you sure?" naming the items, and on yes sends `creditStored: true`. The API then closes
those אפסון records as CREDITED and returns the signature with the rest, in the same transaction. No extra
signature: nothing leaves the shelf (same reasoning as זכה הכל). Without the flag the API still answers 409.

## Hardening (follow-up in the same PR)
- **Movement note:** a unit credited out of אפסון writes "זוכה מאפסון" in its RETURN movement (זכה הכל and form edit).
- **"זכה את כולם" removed** from the web (button, dialog, hooks, strings); the API routes stay unused.
- **זכה הכל is one transaction:** `POST /signatures/soldier/:id/return-all` returns everything he holds or nothing.
  The dialog used to loop one call per item, so a failure midway left him half-cleared.
- **Race (not fixed):** a store in אפסון landing in the same instant as an edit could slip past the check. Closing
  it needs a row lock, which is raw SQL (banned by `no-raw-sql.spec`) and which Prisma cannot express. Left as is: it
  needs two operators on the same soldier in the same second.
- **Repeated item in the basket:** the editor's "drops a stored item?" check uses the last row for an item, like the
  server (`storedAtRisk`, unit-tested).
- **Tests:** web test for the confirm in זכה הכל; unit tests for `storedAtRisk`; API tests for the note and for
  all-or-nothing.
- Not changed: a store done on another screen after the page loaded still gets the API's 409 with an explanation.
