# אפסנאות · חיילים וציוד: find who holds an item

A name search answers "where is X"; the new filter answers "who has this".

- **מחזיק פריט**: a searchable picker listing every item with how many soldiers of the company hold it
  ("12 מחזיקים"; items nobody holds appear only when typed). Pick one or more; each becomes a removable chip.
  With two or more, choose **אחד מהם** (any) or **כולם** (all).
- **ציוד**: הכל · מחזיקים · בלי ציוד, for "who holds anything" and "who is clear". Disabled while items are picked
  (picking an item already means "holds it").
- The name search stays; all parts combine. A summary (`N מתוך M חיילים`) and **נקה סינון** sit beside them; switching
  company resets the filter.
- Picked items are highlighted (column header, cells, and first on the phone cards). Equipment that has no column
  (unit equipment) is findable too: the API now returns `others` per soldier and `otherItems`, and a picked item with no
  column is shown as an extra column. The footer totals the shown soldiers while filtering.
- Fix: the row button wrapped to three lines in a narrow column. It is now one line ("עדכון"), and the action column is
  sticky at the row end so it stays reachable when the table scrolls sideways.

Tests: `gridFilter.test.ts`, `QuartermasterGridPage.test.tsx`, `quartermaster-grid.e2e.spec.ts`.
