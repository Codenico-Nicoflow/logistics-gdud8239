# Back from print pages / PDF, and a visible "החלף חייל"

## Back from documents
Print pages (1008, ספירה, איפסון, אפסנאות forms) and the מסכם history PDF opened in a new tab. On a phone, above all an
installed web app, that tab has no browser back button, so there was no way out.

- The HTML print pages (`printButton` in `apps/api/src/common/print-page.ts`) now carry a "→ חזרה" button beside the
  print button: back when the tab has history, else close the tab, else go to the app.
- The מסכם history PDF opens in an in-app full-screen viewer with its own "חזור" button (and a link to open it in a
  separate tab). A PDF is the browser's own viewer, so nothing can be injected into it.

## "החלף חייל"
On ניפוק step 2 (and the same card on אפסנאות) it was a small text link. It is now a bordered `quiet` button with a ⇄
icon, 40px high like the other row actions.

## iPhone: taps needing several presses, print doing nothing
- Tailwind 3 emits `hover:` styles on touch devices too, and iOS Safari treats the first tap on an element whose
  `:hover` changes how it looks (every `Button` lifts and glows on hover) as the hover, not the click. Tailwind's
  `future.hoverOnlyWhenSupported` now limits `hover:` to devices that can hover, and the hand-written `:hover` rules
  in `index.css` sit inside `@media (hover: hover)`.
- `window.print()` is not available in an installed web app on iOS. The print pages show a hint on iOS (share button
  → הדפסה, or open in Safari). Not verified on a device.
