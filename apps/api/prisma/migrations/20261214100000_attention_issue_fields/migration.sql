-- דרוש טיפול: an issue can now be settled from the app, so it records who did it and how, and keeps the receipt number
-- the file had so that giving the row an item later can sign it with that receipt.
ALTER TABLE "import_issues" ADD COLUMN "receipt_no" TEXT;
ALTER TABLE "import_issues" ADD COLUMN "resolved_by_user_id" TEXT;
ALTER TABLE "import_issues" ADD COLUMN "resolution" TEXT;
ALTER TABLE "import_issues" ADD CONSTRAINT "import_issues_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
