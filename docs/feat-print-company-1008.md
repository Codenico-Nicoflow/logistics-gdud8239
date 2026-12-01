# הדפסת טפסי 1008 של פלוגה שלמה

On חתימות, once a company is chosen in the filter, a bar says how many 1008s the company holds and opens them all as
one document, one form per page, ready to print or save as PDF.

- `GET /issue-forms/company-print/summary?company=` → `{ soldiers, forms, withoutForm }`.
- `GET /issue-forms/company-print?company=` → HTML print page: the **latest signed 1008** of every soldier of the company
  who holds something now, in name order, each starting on its own page (same sheet as printing one form; the single-form
  renderer was split into `sheetsOfForm` + `documentOf` so both share it).
- A soldier with open equipment but no 1008 (imported from the old records) cannot be printed; the bar says how many are
  left out. A soldier who handed everything back is not in the stack.
- Same readers as printing one form (admin, logistics with the armory, viewer); a company-scoped user can only ask for his
  own company; armory only (`@RequireDomain('armory')` on the controller).
- The form is the latest as signed, not a rebuild of today's holdings: after a partial credit it still shows what was signed.
