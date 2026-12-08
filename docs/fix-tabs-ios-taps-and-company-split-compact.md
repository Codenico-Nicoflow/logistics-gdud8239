# Tab taps on iPhone, and a leaner חלוקה לפלוגות

- `TabBar` links and the new `ChipBar` links get `touch-manipulation` on the element itself, as the other tap targets
  already have (the body-level rule does not reliably reach a link inside a scrolling or animated container on iOS).
- חלוקה לפלוגות: the per-company cards (held total, allocation usage %, bar, over-allocation note), their explanation
  and the "סה"כ אצל הפלוגות" card are gone; the allocation usage lives with the plan on תקופת שרות. Only the table
  remains (the item-count card went too). Table rows (and the phone cards) are tighter. The guide text matches.
