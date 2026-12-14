# Searchable dropdowns

`Select` (`components/ui.tsx`) is the one dropdown used across the app. Lists of 8 or more options (items in
the kit editor, weapons on חלוקה לפלוגות, items on דרוש טיפול and so on) now open as a filter box plus the
options, instead of a native list you can only scroll. Shorter lists stay native `<select>`, which is what
phones handle best. No screen changed: the switch is by option count, so any new long dropdown gets search for
free. Enter picks the first match, Escape or a click outside closes it.
