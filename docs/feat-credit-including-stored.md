# זכה הכל: credit stored (אפסון) items too, after a confirmation

Before: crediting a soldier's items failed for any signature with units in אפסון ("הפריט מאופסן — יש לזכות אותו
ממסך האפסון"), so a soldier who never came back could not be cleared in one go.

Now the זכה הכל dialog lists the stored items and asks "are you sure?" (button: זכה גם את המאופסנים). Confirming
sends `includeStored: true`; the API closes those אפסון records as CREDITED, then credits the whole signature, all
in one transaction (RETURN movement as always). Without the flag the old refusal stays.

No signature is asked: collecting from אפסון needs one because the soldier takes the item out; crediting leaves
it on the shelf and is already signature-free on the אפסון screen. The closed record keeps who closed it and why
("זוכה יחד עם יתר הציוד").
