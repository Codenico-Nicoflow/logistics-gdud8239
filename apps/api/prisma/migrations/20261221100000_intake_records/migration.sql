-- The armory's stock log: equipment received, a מסד counted into מצבה, a מסד sent to or back from repair. Append-only
-- like `movements`; the item is a loose reference so the log outlives the item.
CREATE TYPE "IntakeRecordKind" AS ENUM ('INTAKE', 'ADD_TO_STOCK', 'ADD_INSTANCE', 'TO_REPAIR', 'FROM_REPAIR');

CREATE TABLE "intake_records" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "kind" "IntakeRecordKind" NOT NULL,
    "item_id" TEXT NOT NULL,
    "item_name_snapshot" TEXT NOT NULL,
    "serial" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "actor_name" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "intake_records_battalion_id_at_idx" ON "intake_records"("battalion_id", "at");
CREATE INDEX "intake_records_item_id_idx" ON "intake_records"("item_id");

ALTER TABLE "intake_records" ADD CONSTRAINT "intake_records_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "intake_records" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "intake_records" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());

CREATE FUNCTION "intake_records_append_only"() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'intake_records is append-only (attempted %)', TG_OP; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "intake_records_no_update_delete"
  BEFORE UPDATE OR DELETE ON "intake_records"
  FOR EACH ROW EXECUTE FUNCTION "intake_records_append_only"();
