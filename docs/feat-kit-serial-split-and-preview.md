# Kits for sets (two drones + one controller)

A set is built from two nested kits, which the kit model already supports (3 levels, quantities multiplied down
the chain, see `feat-editable-item-kits.md`):

1. The kit of the single unit, e.g. רחפן אווטה: its propellers, charger, batteries.
2. The kit of the set item, e.g. "אווטה זוג": רחפן אווטה ×2 and שלט ×1. Everything under the drone is doubled,
   the controller stays one.

Two things made that awkward and are fixed here:

- **Numbered items split into rows.** A kit line asking for 2 of an item that has a מסד used to become one
  basket row of quantity 2, which cannot take two מסדים. `linesForKit` (`BasketStep.tsx`) now adds one row per
  unit for a numbered item; plain items keep one row with the quantity.
- **"מה יגיע בפועל" on the ערכות screen.** The saved kit, expanded and multiplied as the basket will get it
  (it reads the same `/issue-bundle` the basket uses), with a tag on lines that bring a kit of their own. A
  quantity that doubles because of nesting is now visible when the kit is built instead of at the soldier.
