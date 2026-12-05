-- The order items are listed in is now set by hand. Existing items are numbered in the order they were shown
-- until now (category, then name), per battalion, so nothing moves the day this ships.
ALTER TABLE "items" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;

UPDATE "items" i
   SET "sort_order" = r.n
  FROM (
    SELECT id, (row_number() OVER (PARTITION BY battalion_id ORDER BY category, name)) * 10 AS n
      FROM "items"
  ) r
 WHERE r.id = i.id;
