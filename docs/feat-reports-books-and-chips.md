# דוחות: two books with floating chips

דוחות showed six tabs side by side for an admin (more with every new report). They are now two top tabs, one per world,
with the individual reports as chips under the open tab:

- **דוחות נשקיה**: מסכם · חלוקה לפלוגות · ספירה · תנועות
- **דוחות אפסנאות**: מסכם וספירה · תנועות

How it works (`apps/web/src/app/navConfig.ts`, `HubLayout.tsx`, `ChipBar` in `components/ui.tsx`):

- A hub may declare `books`; a tab with `book` is a chip inside that book, with a short `chip` label (the book already
  names the world, while `label` keeps the full "… נשקיה" name the nav rules require elsewhere).
- Every report keeps its own tab id and address (`/reports`, `/reports/counts`, `/reports/qm-summary` …), so links,
  bookmarks, legacy redirects and role/module/domain filtering are unchanged. Only the frame around them changed.
- A person who can open one book gets no book tab; a book with one report gets no chip row (a סמג"ד still sees a bare
  screen).
- The chips are a glass track with one green pill that glides (a spring curve, `transform`/`width` only) to the open
  chip, measured from the chip so any label width works. On a phone the row scrolls sideways and keeps the open chip in
  view. The pill does not glide on first paint, and reduced-motion turns the glide and the report's ease-in off.
- Each report eases in under the chips (`view-in`, `backwards` fill so no transformed layer stays behind).

Other hubs are untouched; `books` is opt-in, so another hub can use it later.
