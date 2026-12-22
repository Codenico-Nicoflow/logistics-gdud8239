# feat: credit one item from חתימות

Crediting a single item used to mean opening the soldier's whole signature, returning everything and signing again for what he keeps.

חתימות ← the soldier ← פריטים מוחזקים now has a **זכה** button on every line. It calls `POST /signatures/:id/return`, which already existed and touches only that signature: the rest of his equipment stays signed and no new 1008 is made.

- A bulk line (no מסד) asks for a quantity, default all, so 1 of 3 can come back; a מסד always returns whole.
- Units sitting in אפסון are not credited here (that screen closes their record): a line that is all stored has no button, and a partly stored one offers only the rest.
- Same hold-back as "זכה הכל": crediting the soldier's last armory line while אפסנאות holds equipment on him is blocked for non-admins and needs a reason from an admin. A partial return or a line still holding stored units leaves him something, so it is not held back.
- Attached/kit items are not credited along with it: nothing links a signed line to the kit it was issued with. Out of scope on purpose.
