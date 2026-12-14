# The 18:00 report reaches Slack with readable PDFs

Slack's iPhone preview of an Excel file draws Hebrew as empty boxes (the file itself is fine and opens correctly
in Excel or Numbers). That cannot be fixed from our side, so, as for מסכם (see `fix-report-pdf-hebrew-and-history`),
the nightly "דוח צל"מ יומי" now goes with PDFs that carry their Hebrew font inside:

- `מסכם-<date>.pdf`: the day's מסכם, the same PDF "סיים יום" sends.
- `חתימות-<date>.pdf`: the headline figures and everything signed for right now by company and soldier
  (`ExcelExportService.slackPdfs`, drawn by `excel/holdings-pdf.ts`), the readable twin of the workbook's סקירה and
  חתימות sheets.

They go in the same Slack message as the workbook. If a PDF cannot be built it is skipped with a warning: the
workbook is the backup and is always sent.
