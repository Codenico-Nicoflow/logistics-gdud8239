# 1008 as a PDF file

An installed web app on iOS cannot print a web page (`window.print()` does nothing there), so the HTML print page was a
dead end on the phone. The same form is now also available as a real PDF, which iOS can share, print or save to Files.

- `GET /api/issue-forms/:id/pdf` and `GET /api/issue-forms/company-pdf?company=` (a company's 1008s in one file). Same
  roles, company scope and `print` rate tier as the print pages.
- `issue-forms/issue-form-pdf.ts` draws the same sheet as the HTML: masthead, receipt/company/phone box, the six
  columns, ruled blank rows, declaration, both parties and the signature, footer. One sheet per page; a long form
  continues on whole further sheets (same `paginate`, twelve-row cap). Hebrew uses the embedded font in
  `common/pdf-text.ts`, which gained `widthOfText` and `wrapText`.
- A stored signature that does not decode is drawn as "החתימה לא נקראה" instead of failing the form.
- The HTML print page gets "הורד / שתף PDF" (issue-forms pages only). It fetches the file when the page opens so the
  tap can hand it straight to the share sheet on a touch device (iOS allows that only inside a tap); elsewhere it
  downloads. The print page's CSP now allows `connect-src 'self'` for that.
- Not covered yet: the אפסנאות forms, ספירה and איפסון (the HTML print remains for them).

The HTML print stays the reference layout; the PDF is a second drawing of it and may differ by a few points.
