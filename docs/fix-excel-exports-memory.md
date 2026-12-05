# ייצוא אקסל ו-אפסנאות: לא לגמור את הזיכרון

Audit after the armory import crashed Render (`JavaScript heap out of memory`): two more places could do the same.

## דוח תנועות (download)
Built whole in memory from an unbounded log: a sheet like it ran out of a 256 MB heap between 20,000 and 30,000 rows. It is now
**streamed** (`ExcelJS.stream.xlsx.WorkbookWriter`): movements are read 1,000 at a time, newest first, and each row is released
once written. 60,000 rows exported under a 256 MB heap, about 100 MB above the app's baseline. The file looks the same; the
frozen header is declared when the sheet is created. If it fails midway the connection is cut, so a partial file never passes
for a whole one.

## The full workbook (Excel download, daily snapshot, backup before an armory import)
Still built in memory, so it now lists only the **last 90 days** of movements (`MOVEMENT_DAYS`). The full history is in the
database, the database backup and the movements report.

## אפסנאות import
It needs the whole workbook loaded (it reads several tabs freely). A file that unpacks to more than 15 MB is now refused with
a message saying why (usually empty formatted rows) instead of crashing. The real workbook unpacks to about 1 MB.

## Render settings
The idle API alone measured about 300 MB resident locally, on a 512 MB instance. `render.yaml` now starts the app with
`exec node` (no `npm` process kept waiting beside it) and `--max-old-space-size=384` instead of Node's smaller default.
Movements are not skipped by any import: they are the history, and writing them costs database work, not server memory
(a full first sync of the real file added about 20 MB of heap).

Tests: `test/movements-export-large.e2e.spec.ts`, `quartermaster/import/assert-xlsx-size.spec.ts`.
