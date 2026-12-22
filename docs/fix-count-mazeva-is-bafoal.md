# ספירת נשקיה: עמודת מצבה מראה בפועל

On דוחות נשקיה ← ספירה, the column headed **מצבה** showed the typed מצבה (`authorizedQty`). מסכם, on the same day's figures, already shows בפועל (מצבה minus ימ״ח minus repair) under that name, so the two sheets disagreed for any item with ימ״ח or repair units.

The name stays **מצבה** (what the battalion calls it); the number is now בפועל, from the same `whereabouts()` that מסכם uses.

Covers the screen and the printed documents (the HTML sheet and the PDF share), because both read the rows from `CountsService`: the sheet builder and the print builder. A closed count still freezes only the בנשקייה figure; מנופק and מצבה stay live.
