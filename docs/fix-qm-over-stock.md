# Fix: אפסנאות ניפוק no longer stops at מצבה

## The bug
On the issue screen a line was capped at `what he holds + what is left on the shelf`, i.e. at מצבה. אלונקה 8 has
מצבה 5 and the soldier already holds all 5, so "+" was dead and the server answered 409 "אין מספיק … פנוי". Same for
a sold-out item, which could not even be added to the list.

## Why the rule existed
מצבה is the book figure of what the unit owns, kept as the sum of the movements (`syncStockQty`), and the stock count
reports `gap = counted + held − stock`. The cap kept `held ≤ stock`, so the books could never say a soldier holds more
than the unit owns. It was a guard for the books, but it assumed the books are right. They are not: the figures were
imported from a spreadsheet and can be behind what is physically out. Then the guard blocks the truth instead of an error.

## The fix
- Going past מצבה is allowed. The screen warns ("N מעל המצבה", and a notice that the stock will rise) and sends
  `raiseStock: true`.
- The server raises מצבה by exactly the shortfall with an `INTAKE` movement (reason says it was raised at issue and
  by how much, with the actor and soldier), then recomputes the stock, so the history still sums to מצבה and the
  count's gap stays meaningful.
- Without `raiseStock` a shortfall is still a 409, now `code: QM_OVER_STOCK` with the shortages, so a client that did
  not show the warning cannot inflate the stock by accident. The flag with nothing short changes nothing.
- Sold-out items can be added to a list (tagged "אזל: ירים את המצבה"). An inactive item still cannot grow.
- Handing out remains gated by חיול and the signature as before.

Tests: `quartermaster-forms.e2e.spec.ts` (refusal, raise, flag without shortfall), `QuartermasterIssuePage.test.tsx`, `qmBasket`.
