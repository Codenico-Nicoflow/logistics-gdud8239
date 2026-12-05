# מצבה של פריט מסד ניתנת לעריכה, והחוסר מופיע בדרוש טיפול

A unit can exist before its מסד is known. An admin may now type מצבה for an item that requires a מסד (קטלוג → עריכת פריט);
it creates and deletes no מסדים, and is sent only when changed in the form.

Every active serial item whose מצבה differs from the number of counted מסדים (`in_stock`) is listed live on דרוש טיפול,
**מצבה בלי מסדים**:
- **הוסף מסד**: registers a counted מסד for a unit already in the number; מצבה does not move
  (`POST /attention/stock/serial`). Refused when nothing is missing.
- **שייך N מסדים שכבר רשומים**: counts מסדים that are written down (usually on soldiers), held ones first, up to the gap
  (`POST /attention/stock/count-registered`).
- **עדכן מצבה ל-N** (admin): sets the number to the counted מסדים (`POST /attention/stock/align`). Also the way to settle
  more מסדים than מצבה.

Adding a מסד from the catalog's מסדים dialog or קליטה still means new stock (+1). Each fix writes a security event.
