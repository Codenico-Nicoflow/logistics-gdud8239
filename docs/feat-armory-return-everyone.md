# נשקיה: "זכה את כולם" (admin)

A button on חתימות, admin only, that credits every open armory signature of the battalion in one step.

- `GET /signatures/return-everyone/preview` (admin): how many signatures / soldiers / units it would touch, how many
  signatures have units in אפסון (those units stay on the soldier: the אפסון screen credits them), and how many soldiers
  would be left clear while still holding אפסנאות equipment.
- `POST /signatures/return-everyone` (admin): body `{ confirm: "זכה את כולם", reason }`. Every signature goes through the
  same `applyReturn` as a single credit (a `זיכוי` movement each, notes `זיכוי המוני: <reason>`), all in one transaction,
  so it is everything or nothing. The reason also serves as the admin's override of the אפסנאות hold-back (choosing to
  credit everyone is choosing to let soldiers be clear in the armory). A security event `ARMORY_RETURN_EVERYONE` is written.
- The dialog shows the size first, then asks for the reason and the typed phrase.
- Tests run in a battalion of their own and check another battalion's signature survives.
