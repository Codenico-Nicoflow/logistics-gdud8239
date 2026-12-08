# אפסנאות · חיילים וציוד: an "all" view

The grid showed one company at a time. It now has a **הכל** tab beside the company tabs: every company's soldiers in one
table, each with a tag naming his company, the footer reading "סה"כ בגדוד" (totals across all companies).

- `GET /quartermaster/grid` with an empty or missing `company` returns the whole battalion (it used to answer 404). An
  unknown company code is still 404. Each row now carries `company` (code).
- Same filters, holders filter and "update" button as a single company. The default tab is still the first company.
- Read-only, as before: quantities change only on a signed form.

Tests: `quartermaster-grid.e2e.spec.ts` (all = union of companies, totals add up), `QuartermasterGridPage.test.tsx`.
