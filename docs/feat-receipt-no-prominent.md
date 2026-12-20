# מספר קבלה בולט ונחפש

The receipt number (the note beside the weapon) is what the armory looks for first, but חתימות did not show it or search by it.

- `GET /signatures/holders` returns `receiptNo` per soldier and its `q` search matches it (partial).
- New `ReceiptBadge` (`features/soldiers/ReceiptBadge.tsx`): one loud brass badge, a dashed "ללא מס׳ קבלה" when missing. Used as the first column on חתימות, large in the soldier's detail header, and on חיילים (table and phone cards).
- The חתימות search placeholder now says it searches by receipt number first.
