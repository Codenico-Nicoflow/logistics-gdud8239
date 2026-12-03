# אפסנאות · count history, easier to read

The saved-count dialog was one tiny grey line per item ("נספר בפועל 281 · מצבה 348, מנופק 67") on a pale card, hard to read
and hard to understand, and it never showed the remark on the count itself.

Now (`CountDetail.tsx`):
- Header with the date and who counted; sticky, with a sticky close button, so a long count scrolls underneath.
- Four numbers at the top: counted, תקינים, חסרים, עודפים.
- The remark on the count in a labelled callout, and each line's הערה in its own highlighted box with the label "הערה:".
- Lines that need attention come first (missing, then surplus), matched ones below; a filter shows only the gaps.
- Each line states the verdict on a solid chip ("חסר 2"), and **what was found on the shelf against what was expected there**
  (מצבה less מנופק, with the arithmetic shown) plus what is out with soldiers. A coloured edge marks the kind.
- Secondary text is dark ink at a readable size instead of small grey. The list rows use the same remark style.

No data or API change.
