# אפסנאות: starting over

While the אפסנאות is being set up, a wrong import or a test file needs undoing. Re-uploading the same file changes nothing (existing
items stay, soldiers who already have forms are skipped), and signed forms cannot be deleted from inside the app by design,
so there is one deliberate way to start over.

## What it does

אפסנאות → ייבוא מאקסל → **התחלה מחדש** (admin only). The screen shows exactly what will go (items, signed forms,
movements, counts, rows of equipment held by soldiers, רס"פים), and asks for the word **מחק הכל** to be typed before the
button works. It erases every אפסנאות row of **this battalion** and nothing else: not the soldiers, the companies, the users, the
module setting, the armory, or another battalion's אפסנאות. Form numbering begins again at 1. Afterwards the import page is
ready for a new file.

`GET /quartermaster/reset` (what it would erase) and `POST /quartermaster/reset` (`{ confirm }`): admin only, behind the module and
the domain, refused without the exact phrase. It is recorded in the security log as `QM_RESET` with the counts it removed.

## How the append-only guards stay intact

The forms, form lines, movements, counts and count lines still refuse every UPDATE and DELETE. The one exception is the database
function `qm_reset_battalion_data()`:

- it is `SECURITY DEFINER`, filters by the current battalion explicitly (it runs as the owner, which the tenant policies do not
  bind), and returns what it removed;
- the guards let a change through only when two things are true together: a flag set inside the function, **and** the effective
  user differing from the session user, which is true only inside a `SECURITY DEFINER` function. The application role can set the
  flag but cannot make the second part true anywhere else, so setting it by hand (tested, as the owner) still raises;
- the application role has `EXECUTE` on the function and the API calls it with a static query, so there is no raw SQL with
  interpolation and no `DISABLE TRIGGER`.

## When to take it out

It is a setup tool. Once the אפסנאות is in daily use, the reset should not be reachable; the simplest way is to remove the panel and
the controller, since the function alone cannot be called by anything that is not the application role.
