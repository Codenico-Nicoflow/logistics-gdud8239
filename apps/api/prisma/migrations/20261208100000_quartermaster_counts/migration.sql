-- אפסנאות step 6: physical counts of the shelf. Append-only history with the stock and the held quantity as they
-- were at the count, so each recorded gap stays true.
CREATE TABLE "qm_counts" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "counted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "counted_by_user_id" TEXT NOT NULL,
    "counted_by_name" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "qm_counts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "qm_count_lines" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "count_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "item_name_snapshot" TEXT NOT NULL,
    "stock_snapshot" INTEGER NOT NULL,
    "held_snapshot" INTEGER NOT NULL,
    "counted" INTEGER NOT NULL,
    "gap" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "qm_count_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qm_count_lines_counted_nonnegative" CHECK ("counted" >= 0),
    -- The gap is derived, and the database holds it to the formula so a line can never say something else.
    CONSTRAINT "qm_count_lines_gap_is_derived" CHECK ("gap" = "counted" + "held_snapshot" - "stock_snapshot")
);

CREATE INDEX "qm_counts_battalion_id_counted_at_idx" ON "qm_counts"("battalion_id", "counted_at");
CREATE UNIQUE INDEX "qm_count_lines_count_id_item_id_key" ON "qm_count_lines"("count_id", "item_id");
CREATE INDEX "qm_count_lines_battalion_id_idx" ON "qm_count_lines"("battalion_id");
CREATE INDEX "qm_count_lines_item_id_idx" ON "qm_count_lines"("item_id");

ALTER TABLE "qm_counts" ADD CONSTRAINT "qm_counts_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_counts" ADD CONSTRAINT "qm_counts_counted_by_user_id_fkey" FOREIGN KEY ("counted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_count_lines" ADD CONSTRAINT "qm_count_lines_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_count_lines" ADD CONSTRAINT "qm_count_lines_count_id_fkey" FOREIGN KEY ("count_id") REFERENCES "qm_counts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_count_lines" ADD CONSTRAINT "qm_count_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "qm_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "qm_counts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_counts" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
ALTER TABLE "qm_count_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_count_lines" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());

-- Evidence: append-only, with the guard function step 3 added.
CREATE TRIGGER "qm_counts_no_update_delete"
  BEFORE UPDATE OR DELETE ON "qm_counts"
  FOR EACH ROW EXECUTE FUNCTION "qm_forms_append_only"();
CREATE TRIGGER "qm_count_lines_no_update_delete"
  BEFORE UPDATE OR DELETE ON "qm_count_lines"
  FOR EACH ROW EXECUTE FUNCTION "qm_forms_append_only"();
