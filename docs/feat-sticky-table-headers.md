# Sticky table headers

Every data table keeps its header in view while its rows scroll, on desk and on phone.

- A table that only scrolled sideways had no vertical scroll for a sticky header to stick to. `TableScroll` (and the
  three tables with their own wrapper: אפסנאות grid, מסכם, soldier allocation grid) now use `.table-sticky`: the box
  scrolls both ways, is as tall as the screen under the page header (`100dvh - 11rem`), and pins `thead th`.
- The header's z-index (20) sits above the sticky first column's (10), so the corner cell covers it.
- The card lists shown below `sm:` have no header row, so they are unchanged; the wide grids that stay tables on a
  phone get the sticky header there too.
