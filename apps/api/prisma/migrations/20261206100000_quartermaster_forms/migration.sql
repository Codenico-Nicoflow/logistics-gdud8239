-- אפסנאות step 3: signed forms and what each soldier holds. Same rules as the rest of the tenant tables:
-- battalion_id with the default and foreign key, row-level security, and an append-only trigger on the evidence.

ALTER TYPE "QmMovementKind" ADD VALUE 'ISSUE';
ALTER TYPE "QmMovementKind" ADD VALUE 'RETURN';

CREATE TYPE "QmFormKind" AS ENUM ('ISSUE', 'UPDATE', 'RETURN');

CREATE TABLE "qm_form_counters" (
    "battalion_id" TEXT NOT NULL,
    "last_form_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "qm_form_counters_pkey" PRIMARY KEY ("battalion_id")
);

CREATE TABLE "qm_forms" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "form_no" INTEGER NOT NULL,
    "kind" "QmFormKind" NOT NULL,
    "soldier_id" TEXT NOT NULL,
    "soldier_name_snapshot" TEXT NOT NULL,
    "personal_number_snapshot" TEXT,
    "company_snapshot" TEXT NOT NULL,
    "phone_snapshot" TEXT,
    "receipt_no" TEXT,
    "signature_image" TEXT NOT NULL,
    "signed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by_user_id" TEXT NOT NULL,
    "issued_by_name_snapshot" TEXT NOT NULL,
    "notes" TEXT,
    "supersedes_form_id" TEXT,

    CONSTRAINT "qm_forms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "qm_form_lines" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "form_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "item_name_snapshot" TEXT NOT NULL,
    "unit_of_measure" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_notes" TEXT,

    CONSTRAINT "qm_form_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qm_form_lines_quantity_positive" CHECK ("quantity" > 0)
);

CREATE TABLE "qm_holdings" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "soldier_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "qm_holdings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qm_holdings_quantity_positive" CHECK ("quantity" > 0)
);

ALTER TABLE "qm_movements" ADD COLUMN "soldier_id" TEXT, ADD COLUMN "form_id" TEXT;
-- Compared as text on purpose: a value added to an enum cannot be used in the transaction that adds it.
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_issue_return_has_soldier_and_form"
    CHECK ("kind"::text NOT IN ('ISSUE', 'RETURN') OR ("soldier_id" IS NOT NULL AND "form_id" IS NOT NULL));

CREATE UNIQUE INDEX "qm_forms_supersedes_form_id_key" ON "qm_forms"("supersedes_form_id");
CREATE UNIQUE INDEX "qm_forms_battalion_id_form_no_key" ON "qm_forms"("battalion_id", "form_no");
CREATE INDEX "qm_forms_soldier_id_signed_at_idx" ON "qm_forms"("soldier_id", "signed_at");
CREATE INDEX "qm_forms_battalion_id_signed_at_idx" ON "qm_forms"("battalion_id", "signed_at");
CREATE UNIQUE INDEX "qm_form_lines_form_id_item_id_key" ON "qm_form_lines"("form_id", "item_id");
CREATE INDEX "qm_form_lines_battalion_id_idx" ON "qm_form_lines"("battalion_id");
CREATE UNIQUE INDEX "qm_holdings_soldier_id_item_id_key" ON "qm_holdings"("soldier_id", "item_id");
CREATE INDEX "qm_holdings_battalion_id_idx" ON "qm_holdings"("battalion_id");
CREATE INDEX "qm_holdings_item_id_idx" ON "qm_holdings"("item_id");

ALTER TABLE "qm_form_counters" ADD CONSTRAINT "qm_form_counters_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_soldier_id_fkey" FOREIGN KEY ("soldier_id") REFERENCES "soldiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_issued_by_user_id_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_supersedes_form_id_fkey" FOREIGN KEY ("supersedes_form_id") REFERENCES "qm_forms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_form_lines" ADD CONSTRAINT "qm_form_lines_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_form_lines" ADD CONSTRAINT "qm_form_lines_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "qm_forms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_form_lines" ADD CONSTRAINT "qm_form_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "qm_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_holdings" ADD CONSTRAINT "qm_holdings_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_holdings" ADD CONSTRAINT "qm_holdings_soldier_id_fkey" FOREIGN KEY ("soldier_id") REFERENCES "soldiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_holdings" ADD CONSTRAINT "qm_holdings_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "qm_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_soldier_id_fkey" FOREIGN KEY ("soldier_id") REFERENCES "soldiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "qm_forms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant isolation, same policy as every battalion table.
ALTER TABLE "qm_form_counters" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_form_counters" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
ALTER TABLE "qm_forms" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_forms" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
ALTER TABLE "qm_form_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_form_lines" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
ALTER TABLE "qm_holdings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_holdings" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());

-- A signed form is evidence: append-only, enforced here and not only by leaving out the routes.
CREATE OR REPLACE FUNCTION "qm_forms_append_only"() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only (attempted %)', TG_TABLE_NAME, TG_OP; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "qm_forms_no_update_delete"
  BEFORE UPDATE OR DELETE ON "qm_forms"
  FOR EACH ROW EXECUTE FUNCTION "qm_forms_append_only"();
CREATE TRIGGER "qm_form_lines_no_update_delete"
  BEFORE UPDATE OR DELETE ON "qm_form_lines"
  FOR EACH ROW EXECUTE FUNCTION "qm_forms_append_only"();
