# Catalog search, קליטת ציוד confirmation + stock log, ספירת נשקיה quantities

Three small gaps found in daily use.

## 1. Search in the catalog
קטלוג נשקיה had no search (קטלוג ומלאי אפסנאות already did). It now has the same field, and matches the item's
name-mapping aliases too (`itemMatches`), so the sheet's own name ("MMX3") finds the catalog item.

## 2. קליטת ציוד: confirm first, and a log of its own
- **Confirmation.** "קלוט" no longer submits straight away. A dialog lists, per item, the exact מסדים and bulk quantity
  that will be added and the current מצבה, with a total. Only "אשר וקלוט" sends.
- **`intake_records`** (new, append-only by DB trigger, tenant row-level security like every tenant table). One line for
  each of: קליטת ציוד (`INTAKE`, only for a מסד or quantity that really changed something; a מסד already in stock leaves
  no line), a מסד counted into מצבה (`ADD_TO_STOCK`, "הוסף למצבה"), a מסד typed in the instances dialog
  (`ADD_INSTANCE`), and a מסד going into / out of repair (`TO_REPAIR` / `FROM_REPAIR`). Item is a loose reference plus a
  name snapshot, so the log survives the item being deleted. `movements` stays what it was: only what a soldier signs or
  hands back.
- **Report.** `GET /api/intake/records?from&to&kind` (admin, logistics) and a new chip **קליטות** in דוחות ← נשקיה
  (`/reports/intake-log`): range picker like תנועות נשקיה, kind filter, search; cards on a phone, table on a desk.

## 3. ספירת נשקיה shows מצבה and מנופק
The screen and the printed sheet now carry **מצבה**, **מנופק** and **בנשקייה**. Only בנשקייה is signed and frozen at
closing; מצבה and מנופק are live, as מנופק already was, so no stored figure changed and there is no migration for it.
