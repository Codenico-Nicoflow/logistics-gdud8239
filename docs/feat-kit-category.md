# Category ערכה: kit-only items

A set such as "אווטה זוג" needs an item to hang its kit on, but that item is not equipment: adding it to a soldier
put the set itself on the 1008 next to its contents, and it showed up in lists and reports.

`ItemCategory.KIT` (ערכה, migration `20261218100000_item_category_kit`) marks an item that is only a name carrying
a kit:

- **Forced flags.** On create and update the API sets `isSerialized`, `inSummary`, `ifsunAllowed` to false and
  `authorizedQty`, `yamahQty`, repair to 0, whatever was typed. An item that is held or has numbered units cannot
  be switched to it (400).
- **Never issued.** At ניפוק, adding a kit item adds only its contents (`basketAfterAdd`); the item itself is not
  a row. The API also refuses a KIT line on a 1008 and on a signature.
- **Out of every list.** It is kept out of מסכם, ספירה and the Excel summary (`inSummary` is false), the movement
  and company reports, and the item pickers on דרוש טיפול, קליטה, מיפוי שמות and חלוקה לפלוגות (`isKitItem`).
  It stays visible in the catalog (to edit it), on ערכות (to build the kit) and in the ניפוק picker (to add it).

To build a set: create the item with category ערכה, give it a kit of its units and shared pieces on ערכות
(see `feat-kit-serial-split-and-preview.md`).
