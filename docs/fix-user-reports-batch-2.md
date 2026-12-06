# Second batch of user reports

## 1. The מסכם on a phone showed boxes instead of Hebrew

"סיים יום" sent only an Excel file to Slack. Slack's phone preview (and a phone's own viewer) draws a spreadsheet with
its own fonts, and Hebrew letters came out as empty boxes. It now sends **a PDF with the Hebrew font embedded**
(Noto Sans Hebrew, the same one the ימי יציאה PDF uses) **and** the Excel, in one message. The text-drawing code moved
to `common/pdf-text.ts` so both PDFs share it; a bracket around Latin text ("(7.62)") is no longer mirrored.

## 2. A history of the מסכם

The live sheet is computed from today's signatures and stock, so an old date read back would show today's numbers.
"סיים יום" now stores the day as it was sent (`daily_summary_snapshots`: the rows, who, when, whether it was a
correction, whether Slack got it). מסכם נשקיה has two tabs, **היום** and **היסטוריה**: a card per finished day with its
gap count, and a detail view in the style of the אפסנאות count (gaps first, "רק פערים" filter) with **הורד PDF**
(`GET /mesakem/history/:id/pdf`, the same PDF Slack got).

Days finished before this change have no stored copy and do not appear.

## 3. Deactivating a soldier from the screen

The server could already deactivate a soldier (hidden from the soldiers list, the ניפוק/אפסון searches, the
company grids and the attention list; refused while he holds equipment) but no screen offered it. The edit dialog now
has "השבת חייל", and the soldiers page has "כלול לא פעילים" to list them again. History is untouched.
