# אפסנאות, step 9: several רס"פים in one company

The מפקדה has several רס"פים, and the first version allowed one per company.

- **Data**: `qm_company_rasaps` is now unique per `(battalion, company, soldier)` instead of `(battalion, company)`. A soldier
  belongs to one company, so he can be a רס"פ of only that one.
- **API**: `GET /quartermaster/rasaps` returns, per company, a list of `rasaps` (each with the soldier, what he holds with the
  notes, and his unit total) and the company total. `PUT /rasaps/:company` became `POST /rasaps/:company` (add one; adding the
  same soldier again changes nothing) and `DELETE /rasaps/:company/:soldierId`. The grid marks every רס"פ of the company.
- **Screen**: a company block lists each רס"פ as a card with his equipment, an "ניפוק / עדכון ציוד" link for him, and "הסרה";
  "הוספת רס"פ" stays on the block, and the search will not offer someone who already is one.
- **Import**: a block title may name several (see `docs/feat-quartermaster-import.md`). The unit equipment of the block goes
  on the first one found, with a warning that it can be divided between them on a form.
- **מסכם**: unchanged and already right: "מנופק" is everything held by soldiers and by every רס"פ, since all are in `qm_holdings`.

Removing a רס"פ never touches his equipment: it stays on his name until it is returned on a form.
