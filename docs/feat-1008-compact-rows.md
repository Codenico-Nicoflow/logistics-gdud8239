# 1008: lower rows, 24 per sheet

A רס"פ signs for dozens of items, and rows sized for the paper form's twelve made a form run to many sheets. The
item rows are now lower and a sheet holds twice as many:

- Table text is 9pt with tight cell padding; a one-line row is 5.7 mm (was 8.4), each further wrapped line 4.0 mm
  (was 5.7). `CHARS_PER_LINE` grew with the smaller font so pagination still predicts what Chrome lays out.
- `ROWS_PER_PAGE` is 24 (was 12). A sheet is still always padded with ruled empty rows up to that many, into
  the room the real rows leave, and the table stretches to the foot of the A4 page, so a short form fills the
  page as before.
- Applies to every sheet built on this layout: the 1008, the אפסנאות forms, the company batch print and the PDF
  twin (`issue-form-pdf.ts`, same constants). The count sheet already scales its rows to fill one A4 page, and
  אפסון is a single page, so they are unchanged.

Checked by printing 6 and 60 lines through headless Chrome and through the PDF builder: one full A4 sheet for 6,
three sheets for 60 (was five or more).
