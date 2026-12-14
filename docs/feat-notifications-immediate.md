# Notifications: the immediate events

Three events notify the moment they happen, on top of `docs/feat-notifications-foundation.md`. In each, the
person who caused it is not notified, because they already know.

| Event | Where | Who |
|---|---|---|
| `MESAKEM_CORRECTED`: a מסכם changed after a count signed it, so the count reopens | `MesakemService.save` | admins only (decided: the logistics staff are not told a מסכם was corrected) |
| `QM_RETURN_OVERRIDE`: an admin let a soldier leave the armory clear while אפסנאות still has equipment on him | `SignaturesService` | quartermaster staff + admins |
| `QM_COUNT_MISSING`: an אפסנאות count with at least one missing line | `QmCountsService.save` | quartermaster staff + admins |

- **Only after the commit.** A release happens inside a transaction (a single return, crediting a soldier's
  everything, crediting everyone, or the armory's Excel sync). `applyReturn` records it in a per-transaction list
  (`trackReleases`), and the notification goes out only after the transaction commits
  (`announceReleases`). A return that rolled back tells nobody.
- **One per action.** Crediting everyone can release 40 soldiers at once. That sends one notification naming the
  first five and the count, not 40.
- **Only what was counted.** An אפסנאות count stores only the lines that were filled in, so an item nobody counted
  never shows as missing. A count with only surpluses sends nothing.
- **Module off.** The אפסנאות events cannot happen with the quartermaster module off: no counts, and nothing held
  that could block a return.
