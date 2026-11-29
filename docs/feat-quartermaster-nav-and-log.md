# אפסנאות: movement report, and where the twin screens live

Two things people kept reaching for: a movement report for אפסנאות, and the אפסנאות's own summary and catalog next to the
armory's, instead of tucked away under their own entry.

## The rule

A screen that exists in both worlds (summary, count, movements, catalog and stock) sits **in the same hub in both, each
named for its world**: a person looking for "the summary" finds both side by side and can tell which is which.

| Hub | Armory | אפסנאות |
|---|---|---|
| דוחות | מסכם נשקיה · ספירת נשקיה · תנועות נשקיה | מסכם וספירת אפסנאות · תנועות אפסנאות |
| ציוד | קטלוג נשקיה · קליטת ציוד נשקיה | קטלוג ומלאי אפסנאות |

The אפסנאות entry keeps the daily work: ניפוק והחזרה, חיילים וציוד, רס"פים, and (admin) the import.

- Armory tabs carry `domain: 'armory'` (summary, count, movements), so a logistics user who works only in אפסנאות does not see
  them; the אפסנאות tabs carry the module and `domain: 'quartermaster'`. `/movements` on the server now requires the armory
  domain too (viewers and the other roles are unaffected: it only narrows logistics).
- A logistics user who works only in אפסנאות lands on its ניפוק (the armory's is not open to him).
- The two addresses the catalog and summary had for a day (`/quartermaster/catalog`, `/quartermaster/summary`) redirect.
- The guide topics follow the new places.

## The report: תנועות אפסנאות

The same shape as the armory's דוח תנועות, over `qm_movements`: grouped by the Israeli day, newest first; a range
(today, yesterday, 7 days, a chosen day), a free search (item, who did it, the reason, the soldier, the receipt number), a
kind (קליטה, גריעה, ניפוק, החזרה, מצבה פותחת) and a company. A signing row shows the soldier and company and opens the form for
printing; a stock movement shows its reason. Read-only.

`GET /quartermaster/log` (filters `q kind company soldierId itemId from to take skip`; paginated). The catalog's per-item
history keeps using `GET /quartermaster/movements`, unchanged.
