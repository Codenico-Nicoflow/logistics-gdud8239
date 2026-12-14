# מערכת: nested tabs

מערכת had eight tabs side by side. It now uses the same `books` mechanism as דוחות: three top tabs, each with its
screens as chips.

- **ארגון**: משתמשים · פלוגות · זהות הגדוד
- **הגדרות**: מודולים · Slack · התראות
- **פלטפורמה**: גדודים · גיבויים (platform operator only)

Every screen keeps its address (`/system/...`), so links, bookmarks and `addressOf` are unchanged. A book the person
cannot open anything in is hidden, and a person with one book gets no top tab bar (handled by `HubLayout`).
Config: `books` on the `system` hub in `navConfig.ts`; labels in `he.nav.systemBooks` and `he.nav.chips`.
