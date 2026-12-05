-- A מסד an Excel import wrote down is not new stock. It stays on the soldier, but no longer counts in מצבה.
ALTER TABLE "item_instances" ADD COLUMN "in_stock" BOOLEAN NOT NULL DEFAULT true;

-- The ones imports already created: a movement of that signature, noted as an import (or settled on דרוש טיפול), for the
-- same serial, written within minutes of the instance itself. A serial registered earlier does not match.
-- Items' מצבה is deliberately not recalculated here: a number typed before any מסד was registered cannot be derived, so
-- it is restored from the backup taken before the import (see docs/fix-import-never-adds-stock.md).
UPDATE "item_instances" i
   SET "in_stock" = false
 WHERE EXISTS (
   SELECT 1
     FROM "signatures" s
     JOIN "movements" m ON m.signature_id = s.id
    WHERE s.item_instance_id = i.id
      AND m.serial_snapshot = i.serial
      AND (m.notes LIKE 'ייבוא מאקסל%' OR m.notes = 'טיפול בדרוש טיפול')
      AND i.created_at BETWEEN m.occurred_at - interval '10 minutes' AND m.occurred_at + interval '10 minutes'
 );
