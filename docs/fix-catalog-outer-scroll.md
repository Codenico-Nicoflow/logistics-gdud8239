# קטלוג נשקיה: one scrollbar

The catalog table sat in `TableScroll`, a box capped at `100dvh - 11rem` with its own vertical scroll. The header,
tabs and toolbar above it are taller than 11rem, so the page scrolled too: a scroll inside a scroll. `TableScroll`
gets a `flow` prop (sideways scroll only, height follows the list) and the catalog uses it. Other tables keep the
sticky-header box.
