# Morning count reads the latest evening מסכם

A morning count on day D signs the מסכם entered at the end of D-1 (`figureDateFor`). When nobody entered a
מסכם that evening, the sheet used to open empty ("לא נספר" on every row).

Now `CountsService.figureDay` falls back to the latest מסכם entered on or before D-1, so the morning count
always starts from the last evening figure that exists. The sheet already names the day it took
(`figureDate`), so the signers can see which one it is. Evening counts are unchanged, and closing a count
still freezes the figures it signed.
