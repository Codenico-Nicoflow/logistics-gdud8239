# "הורד / שתף PDF" on every printable form

An installed web app on iPhone cannot print a web page, so the 1008 print page got a "הורד / שתף PDF" button
that fetches a real PDF and hands it to the share sheet (see `fix-print-button-csp.md`). The other printable
pages never got one. Now each print page has a PDF twin at the same address with `print` → `pdf`:

- `GET /api/counts/:id/pdf` — ספירת נשקייה (`count-session-pdf.ts`)
- `GET /api/ifsun/:id/pdf` — אפסון (`ifsun-pdf.ts`)
- `GET /api/quartermaster/forms/:id/pdf` — אפסנאות forms, drawn by the same builder as the 1008 with the form's wording
- the 1008 routes are unchanged

`printButton` shows the button on any of these paths (filename per path) and falls back to the existing
print / back buttons. Drawing helpers shared by the new PDFs live in `common/pdf-sheet.ts`. Same roles and the
same `print` throttle tier as the HTML pages.
