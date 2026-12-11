# דוח תנועות: a זיכוי from a form edit names the item

When a form edit dropped an item, the RETURN movement it wrote took its item name from the new form's lines, which
by definition no longer list the dropped item: the snapshot was an empty string and the report showed only the
soldier. The write path now takes the name from the signature's own item. The report also falls back to the
linked item when a stored snapshot is empty, so returns written before the fix read correctly too (no data
rewrite: `movements` is append-only).
