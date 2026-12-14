# אפסנאות: open and print the signed forms from חיילים וציוד

The armory has the חתימות screen and a company print of the 1008s; the אפסנאות had links to a form only in the
issue flow, on the רס"פים card and in the movements, so a form already signed could not be found for printing
from the screen where the soldiers are listed.

On חיילים וציוד:

- **"טופס" on every soldier** who has a signed form (desk table and phone card): opens his latest form in a new
  tab with the usual print bar (print, share as PDF). The grid carries `latestFormId` per soldier.
- **"הדפס את כל הטפסים של הפלוגה"** for the picked company: `GET /quartermaster/forms/company-print?company=` (HTML)
  and `company-pdf` (PDF, from the print page's share button). Each holder's latest form, one per page, each with
  the wording of what that form did (issue, update, return). A soldier holding nothing is left out.

The batch renderers take a wording per form for this (`renderIssueFormBatch` / `buildIssueFormsPdf` accept a
function as well as one wording; the 1008 batch is unchanged).

## Same behaviour as the armory when a soldier has no form

The selection matches the armory's company print: every soldier who holds equipment, his latest form, and a holder
with no signed form is left out (equipment that came in as an opening balance nobody signed). Like the armory, the
screen says so before the print is opened: `GET /quartermaster/forms/company-print/summary?company=` returns
`{ soldiers, forms, withoutForm }`; the grid shows "N forms to print", "X soldiers with equipment but no signed form
will not be included", and hides the button when there is nothing to print.
