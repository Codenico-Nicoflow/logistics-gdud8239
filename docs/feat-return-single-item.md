# feat: credit one item from חתימות

Crediting a single item used to mean opening the soldier's whole signature, returning everything and signing again for what he keeps.

חתימות ← the soldier ← פריטים מוחזקים now has a **זכה** button on every line. It calls `POST /signatures/:id/return`, which already existed and touches only that signature: the rest of his equipment stays signed and no new 1008 is made.

- A bulk line (no מסד) asks for a quantity, default all, so 1 of 3 can come back; a מסד always returns whole.
- Units sitting in אפסון are not credited here (that screen closes their record): a line that is all stored has no button, and a partly stored one offers only the rest.
- Same hold-back as "זכה הכל": crediting the soldier's last armory line while אפסנאות holds equipment on him is blocked for non-admins and needs a reason from an admin. A partial return or a line still holding stored units leaves him something, so it is not held back.
## Kit pieces (ערכה)
- The זכה dialog lists the pieces of the item's kit (M-4 → מחסניות, רצועה, מתפסים…) that the soldier still holds, ticked by default, each sized by the kit (kit quantity × units returned) and capped at what he really holds. Untick a piece to leave it on him.
- Nothing links a signed line to the kit it was issued with, so this reads the kit as defined now plus his own lines. If the kit was edited since the issue, or he holds extras, the operator sees the proposal and fixes it by ticking.
- With pieces ticked, one call `POST /signatures/return-many` credits them all in one transaction (all or nothing, same אפסנאות hold-back, movements per line). Hold-back is judged on whether every line he holds goes whole.

## Emptying the edit modal
"ערוך פריטים וחתום מחדש" cannot continue with an empty basket. When the basket is empty the modal now says so and offers **זכה הכל**, which opens the existing credit-everything dialog.

## Removing a kit's base item from the basket
In the edit modal (and in ניפוק, same basket step), removing a row whose item has a kit asks "להסיר גם את הערכה של …?" when pieces of that kit are still in the basket. They are listed ticked (kit quantity × units of the removed line, capped at what the basket holds); unticking keeps a piece. A bigger line (8 מחסניות, kit says 5) loses only the kit's share. With no pieces left the row is removed at once, no question. Read from the kit as defined now: nothing ties a basket row to the kit that added it.
