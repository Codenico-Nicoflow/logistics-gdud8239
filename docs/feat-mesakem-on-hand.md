# מסכם נשקיה: מצבה היא מה שנמצא פיזית

מצבה on מסכם נשקיה used to be the item's total. It is now what should physically be at the armory: **the total less what is
in ימ״ח and less what is out for repair** (the catalog's בפועל). M-16: 153 total, 34 in ימ״ח → **119**.

- The gap is measured against that number, so units that are legitimately away no longer show as missing.
- When something is away, a small line under the figure says where: `מתוך 153 · ימ״ח 34 · תיקון 1`.
- Same figure in the מסכם Excel sheet, the Slack send and `GET /reports/summary`.
- Items under אפסון (a soldier left them in the armory) are physically here, so they stay in the figure, as before.
- Repair counts the catalog's typed number for bulk items, and מסדים marked בתיקון (only counted-in-stock ones) for serial items.

Nothing is stored differently; `GET /mesakem/sheet` adds `onHandQty`, `yamahQty`, `repairQty` beside `authorizedQty`.
