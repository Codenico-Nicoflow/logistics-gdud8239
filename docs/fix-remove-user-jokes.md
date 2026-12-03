# Fix: no more per-user inside jokes

The code special-cased one account (`username === 'shunem'`), which is why only that user saw odd text:

- the rail showed "חייל של אפי" instead of his role, the users table tagged him "סתם אפס" and pinned him under the super-admin;
- the API refused him to create an admin ("סתם אפס כמוך…") and to rename himself ("לא, אתה לא שווה…"), and the dialogs repeated both.

All of it is removed: roles are shown as roles, ordering is super-admin first then the server's order, and no rule depends on a
particular username. Also neutralised: the super-admin tag ("סופר-מנהל") and the "protected" hint wording.

Not code: his display name is data ("נועם שונם המוצץ"). Change it in מערכת ← משתמשים; movements already written keep the name
they were signed with (append-only).
