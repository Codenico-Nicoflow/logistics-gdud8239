# חתימות: סינון לפי סוג פריט

On the חתימות screen (נשקיה hub) the single "כל הפריטים" dropdown is replaced by the same gesture the אפסנאות grid has:
pick one or more item types and see who is signed for them. "מי חתום על נגב או מאג".

- **Picker**: a searchable list of the catalog's items (in the catalog's order), chips for the chosen ones with a ✕, a
  "ניקוי הסינון" button. With two or more chosen, a pill choice: **אחד מהם לפחות** (default) or **כולם**.
- **The list says why**: each soldier in the filtered list shows the matching items he holds, with quantity
  (`חתום: נגב, מאג ×2`). His other items are still counted and shown when you open him.
- **Server** (`GET /signatures/holders`): new `itemIds` (comma-separated UUIDs, at most 30) and `match` (`any` | `all`).
  Only open signatures count, so a returned נגב does not make someone a holder. `itemId` still works as before. Company and
  free-text search narrow the same list. A bad id or `match` is a 400. `GET /signatures` (the flat list) accepts `itemIds` too.
- `components/Pills.tsx` is the any/all pill row, moved out of the אפסנאות grid filter so both use one component.

Tests: `test/signatures-holders-filter.e2e.spec.ts` (any, all, returned signature, company, search, bad input),
`features/signatures/HolderItemFilter.test.tsx`.
