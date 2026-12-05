# מחיקת פריט מסבירה מה חוסם

Deleting a catalog item could be offered and then fail with only "הרשומה קשורה לנתונים אחרים": the deletion check counted open
signatures, מסדים, movements and kits, but the database also refuses for **credited signatures, signed 1008 lines, ספירת נשקיה
lines and מסכם figures**. The check now counts all of them and lists them in the dialog, which offers **השבת** instead: the
item leaves the screens and the history stays readable.

Test: `test/item-delete-reasons.e2e.spec.ts`.
