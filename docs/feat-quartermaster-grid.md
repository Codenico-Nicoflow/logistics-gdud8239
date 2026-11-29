# אפסנאות, step 5: the soldiers-by-equipment grid and the רס"פים

Two read-only views of what signed forms put in `qm_holdings`, replacing the spreadsheet's company tabs and its רספים tab.
Builds on `docs/feat-quartermaster-forms.md` and `docs/feat-quartermaster-issue-screen.md`.

## חיילים וציוד

A company picker, then a row per soldier and a column per item marked **"show in the grid"** (set on the catalog item:
a table or a kettle does not get a column). The foot of the table totals each column for the company.

- **Read-only on purpose.** A number typed into a cell would have no form behind it. A row's "ניפוק / עדכון" opens the
  issue screen with that soldier already chosen (the soldier travels in the link's router state, and the issue screen
  validates its shape before trusting it).
- **Nothing a soldier holds is hidden.** Equipment that has no column is counted per soldier as "+N ציוד נוסף".
- A soldier who is **no longer active stays while he still holds something**; one who holds nothing and is inactive is gone.
  A deactivated item keeps its column while anyone in the company still holds it.
- **Phone**: a card per soldier with what he holds as chips, since a wide table cannot be read on a phone. **Desk**: the
  table, with the soldier column pinned while the item columns scroll (it is a report, so sideways scrolling is fine).
- Companies are data (the picker asks `useCompanies()`); search filters by name or personal number.

`GET /quartermaster/grid?company=CODE`: unknown company is a 404.

## רס"פים

One block per active company: its רס"פים, each with everything he holds and the note beside each line, and a unit total.
A company may have **several** (the מפקדה does). Each is an **ordinary soldier of the company**; naming him
(`qm_company_rasaps`, unique per company and soldier, keyed by company code like every company reference) only says whose
list to show. He signs on the same forms as anyone, so there is no second mechanism.

- Added from a search of that company's soldiers; the server refuses a soldier of another company, an inactive or unknown
  one, and adding the same soldier twice changes nothing. "הסרה" takes one off the list without touching the others or his equipment.
- A line's note ("נלקח על ידי …") is the one from his latest form.
- In the מסכם, "מנופק" is the sum of what is held by soldiers **and** all רס"פים, since they are all in `qm_holdings`.

`GET /quartermaster/rasaps`, `POST /quartermaster/rasaps/:company` (`{ soldierId }`),
`DELETE /quartermaster/rasaps/:company/:soldierId`. Same three gates as the rest of אפסנאות (module, domain, admin or logistics).

## Not here

ספירה and the summary (next), the Excel import, the armory hooks.
