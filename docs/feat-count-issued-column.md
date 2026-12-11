# ספירת נשקיה: מנופק column

The count screen lists only the בנשקייה figure per item. It now also shows **מנופק**, the total out with soldiers
for that item, so the two signers see both numbers side by side.

- Same figure as מסכם (open signatures less units in אפסון), from `MesakemService.issuedNow()`.
- Live, never frozen: only בנשקייה is stored when a count closes, so a closed count shows today's מנופק. That is
  how מסכם's own מנופק already behaves.
- Screen only; the printed count sheet (a paper form) is unchanged.
