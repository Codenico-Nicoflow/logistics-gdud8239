# אפסנאות: a return is credited, not signed

In the armory crediting a soldier needs no signature, so in אפסנאות it no longer does either.

- Taking equipment back (the whole list or part of it) is saved at once from the issue screen with a **זכה** button;
  the signature step only appears when the soldier is handed more than he held.
- API: `signatureImage` is optional on `POST /quartermaster/forms`. It is required when any line goes up
  (`400 נדרשת חתימת החייל` otherwise) and ignored when nothing does.
- A form that hands nothing over is recorded as kind `RETURN` (whole or partial), unsigned. It still lands as a form
  record so the history and the soldier's live list stay one chain, and it can be opened and printed
  ("ההחזרה אינה טעונה חתימה").
- Migration `20261212100000_quartermaster_unsigned_returns`: the check "signed unless OPENING" becomes "signed unless
  OPENING or RETURN". ISSUE and UPDATE still need a signature at the database.
