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
