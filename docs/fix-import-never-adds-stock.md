# ייבוא ודרוש טיפול לא מוסיפים מלאי

## Bug
For a serial item מצבה is the count of its registered מסדים. The armory import registered every serial the file listed that the
app did not know, and recounted: M-4 went 364 → 377, M-16 153 → 158. Worse, an item whose מצבה had been typed before any מסד
was registered was overwritten by the count (ציין לייזר 45 → 22). The armory's מצבה is theirs to set; the file only says who holds what.

## Fix
- `item_instances.in_stock` (default true). The import and דרוש טיפול create a serial with `in_stock = false` and no longer
  recount anything. `syncAuthorizedQty` and `computeOnHand` count only `in_stock` מסדים.
- קטלוג → מסדים shows such a serial as "לא נספר במצבה" with "הוסף למצבה" (admin, `PATCH /items/instances/:id/stock`), which
  moves מצבה by exactly one.
- Migration `20261215100000_instance_in_stock` marks the serials earlier imports created. It does **not** rewrite מצבה: a typed
  number cannot be derived. Restore it from the `pre_import` backup of the first import (מסכם sheet).

## So it cannot happen again (production too)
- Nothing recounts מצבה from the register any more. It moves only on קליטה, הוספת מסד, הסרת מסד and "הוסף למצבה", by exactly
  what was added or removed. A hand ניפוק of an unknown serial records it as held, not as stock. An intake sheet listing a
  serial that was only written down turns it into stock (+1). Replacing a repaired unit leaves מצבה as it is.
- The migration changes no מצבה at all. On a battalion where the earlier import already ran, the numbers it changed stay
  until they are restored from that import's `pre_import` backup.
