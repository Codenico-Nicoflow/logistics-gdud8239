# אפסנאות, step 4: the ניפוק והחזרה screen

The screen that drives the signed forms from step 3 (`docs/feat-quartermaster-forms.md`). A new first tab in the
אפסנאות hub; the catalog moves to its own tab (`/quartermaster/catalog`).

## One screen for issue, change and return

A form is the whole list a soldier holds, so there is one flow, not three:

1. **Soldier**: the armory's own search (`SoldierSearch`), so a person is found the same way in both worlds.
2. **Equipment**: the list starts as exactly what he holds today. Add from the picker, change a quantity with + / − or
   by typing, take a line off, or "החזרת כל הציוד" to empty it (a return). Each changed line wears a chip (חדש / +n / −n).
   Quantities are clamped to what is on the shelf: what he already holds plus what is left. Sold-out items and items
   already on the list cannot be added. Every line has a note (for "נלקח על ידי …" when someone collects for the רס"פ).
3. **Signature**: what he holds now ← what he will hold, the receipt number, notes, a declaration worded for what the
   form does (issue / update / return) and the drawn signature (the armory's `SignaturePad`).
4. **Done**: the form number, its lines, and a link that opens the printable sheet in a new tab.

`qmBasket.ts` holds the arithmetic (start list, maximum, differences, kind) as pure, tested functions.

## Things worth knowing

- The soldier card shows what he holds, the latest form, and a **"holds armory equipment"** tag when he has open armory
  signatures, so it is known before anything is handed back.
- The **receipt number is suggested** from the soldier's armory number and can be changed; it is never written back to him.
- Nothing can be signed that changes nothing, and a soldier holding nothing cannot sign an empty list.
- An inactive soldier can only hand equipment back.
- An item deactivated after it was issued still shows on his list, and can be kept or handed back but not increased.
- **Previous forms** of the soldier are listed at the bottom with a print link.
- The catalog screen now shows what soldiers hold (`אצל חיילים`) and limits a write-off to what is on the shelf.

## Phone and desk

One column of large controls: round 44 px quantity buttons, a quantity field that opens the numeric keypad, the
action bar sticks to the bottom of the screen above the home bar, and nothing scrolls sideways. Rows rise in one after
another, a changed chip pops, and the step trail's rule changes colour; all of it stops under reduced motion.

## Not here

A kept draft of an unsigned form (the armory keeps one; here a lost list costs a few taps and is rebuilt from what the
soldier holds), the soldiers grid and רס"פים (next), ספירה, the Excel import, the armory hooks.
