# דוח להחזרה (נשקיה ואפסנאות)

Before the end of a reserve period the battalion needs to see what is still signed on each company, and hand each רס"פ a page to chase it with ("who has not returned a strap, a magazine, a helmet").

## Decisions (agreed with the product owner)

- **Live state only.** A signature (armory) or holding (אפסנאות) that is still open *is* the gap, so there is no date picker and no snapshot. The report is stamped with when it was made.
- **Two worlds, never mixed.** One endpoint family per world, each behind its own gates (`@RequireDomain`, and `@RequireModule('quartermaster')` for אפסנאות), reading its own tables. They only share the response shape.
- **Stored (אפסון) is not a gap.** A stored item is still signed to the soldier but sits on the armory shelf, so it is counted in its own column ("באפסון"), never in "חתום ולא הוחזר", and marked on its line.
- **Released soldiers are included**, in a section of their own at the end of each company, and counted in the totals. They are the ones nobody is looking at.
- **No dates in the rasap's file**: soldier name, item, מסד (or `×qty` for what has none).

## What it is

- `GET /reports/open-holdings/{armory|quartermaster}?company=` returns `totals` (item × company, outstanding and stored) and `soldiers` (with their lines).
- `.../pdf` and `.../xlsx` build the same report as a file from the same query, so the screen and the files cannot disagree. The PDF is per company only (it goes to that company's רס"פ): the endpoint refuses a request with no company, and with "all companies" selected the screen offers one PDF button per company. Excel stays one workbook.

## Choosing soldiers for a file

In the by-soldier view each card has a checkbox, with "select all shown" (which follows the search). With soldiers chosen the PDF buttons become one per company *of the chosen*, and Excel follows the same selection. `soldierIds=a,b,c` (uuids, max 150) on the three endpoints; present-but-empty means nobody, never the whole company. A chosen soldier always shows everything he holds, and the file says "חיילים שנבחרו" so a partial page is not taken for the company's list.
- Web: a chip "להחזרה" in each report book (דוחות נשקיה / דוחות אפסנאות). An item list (each with how many are out and per company) is the master; opening an item lists everyone signed on it, by company (on a phone the list and the item take turns). A "by soldier" view shows a card per soldier. Company filter, search by name, personal number, item or מסד, export buttons that follow the filter.
- No migration and no new table: it only reads open signatures and `qm_holdings`.

## Mobile

The report chips (7 in the armory book) no longer scroll sideways on a phone: below `sm` `ChipBar` is one dropdown naming the open report, and from `sm` up it is the pill track as before.

## Both worlds in one view and one file (opt-in)
For someone who works in both worlds (and whose battalion has אפסנאות on), the להחזרה screen gets a checkbox "הצג גם <the other world>", off by default: most days it is one world, and a user with one world never sees it.

- **Screen:** with it on, the by-soldier view shows each soldier once with a titled band per world (green נשקיה, brass אפסנאות; "אין ציוד ב…" when a world is empty). The by-item view stays one world. The KPIs add both worlds.
- **Reads stay separate:** the screen makes two requests (one per world endpoint) and joins them by soldier in the browser; the server never mixes `qm_*` into an armory query. A search hit in one world shows the soldier with what he holds in the other as well.
- **Files:** `GET /reports/open-holdings/both/pdf?company=` (per company, as before) and `/both/xlsx`, both taking `soldierIds`. The PDF is soldier-first: a block per soldier with a band per world, never split across pages, released soldiers last. The Excel has a summary and a detail sheet per world (four sheets).
- **Gate:** the route needs the quartermaster module and the armory domain, and checks אפסנאות by hand (a route carries one domain): a user missing either world gets a 403, never a half-empty file.
