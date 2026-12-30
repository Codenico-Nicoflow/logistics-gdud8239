# Field navigation, אפסנאות badge, per-item intake totals

- **חתימות**: a holder row shows a "ציוד באפסנאות" tag when the soldier still holds אפסנאות equipment, so the operator sees it before opening him and starting a credit (the banner inside the holder panel stays). Still "how many kinds", never "what" (see `armory-link.ts`).
- **Count entry (מסכם נשקייה and אפסנאות)**: a phone's number pad has no return key. `FieldNavBar` (mounted in `Shell`) shows הקודם / הבא / סיום above the keyboard on touch screens while an input marked `data-field-nav` has focus; Enter also moves to the next field. Mark any future list-entry input the same way.
- **Intake confirm dialog (קליטה נשקייה)**: the footer says how many item kinds and how many מסדים, and each item shows its own מסד count. Bulk quantities are no longer summed across different items (200 straps + 250 magazines is not 450 of anything).

## Follow-up: intake item dropdown on iPhone
The suggestion list in קליטה is fixed to the screen (portal, so the table cannot clip it). Its position was measured once, so when the iPhone keyboard scrolled the page and shrank the visual viewport it stayed behind, far above the input. It now re-measures on scroll, resize and `visualViewport` changes.
