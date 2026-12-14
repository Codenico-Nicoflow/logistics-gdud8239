# Search finds long compound names

A name of several words (for example "עז אלדין נסר לדין") was not found: the search split a query into the first
word and "the rest", and required the first word in the first name and the whole rest in the last name, so it
only worked when the person was recorded split exactly at that point.

A query of two or more words now matches when every word is found in the first or the last name, in any order
and however the name is split between the two columns. Applies to the soldier search (ניפוק, חיילים,
and the rest that use `GET /soldiers`), the signatures search, and the filter on חלוקה לפי חייל. A single word is
unchanged. Not covered: a name typed without its space ("עזאלדין") when it is recorded with one.
