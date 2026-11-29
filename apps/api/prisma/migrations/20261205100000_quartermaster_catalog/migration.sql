-- אפסנאות step 2: the quartermaster's own catalog and stock history. Separate from the armory's items and
-- movements on purpose (see docs/feat-quartermaster-catalog.md). Every table has battalion_id with the usual
-- default, foreign key and row-level-security policy.

CREATE TYPE "QmMovementKind" AS ENUM ('OPENING', 'INTAKE', 'WRITE_OFF');

CREATE TABLE "qm_items" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "name" TEXT NOT NULL,
    "unit_of_measure" TEXT NOT NULL DEFAULT 'יח''',
    "show_in_grid" BOOLEAN NOT NULL DEFAULT true,
    "stock_qty" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qm_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qm_items_stock_qty_nonnegative" CHECK ("stock_qty" >= 0)
);

CREATE TABLE "qm_movements" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "item_id" TEXT NOT NULL,
    "item_name_snapshot" TEXT NOT NULL,
    "kind" "QmMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT,
    "actor_user_id" TEXT NOT NULL,
    "actor_name_snapshot" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qm_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qm_movements_quantity_positive" CHECK ("quantity" > 0),
    -- Leaving stock is never silent: a write-off always says why.
    CONSTRAINT "qm_movements_write_off_has_reason" CHECK ("kind" <> 'WRITE_OFF' OR length(btrim(coalesce("reason", ''))) > 0)
);

CREATE UNIQUE INDEX "qm_items_battalion_id_name_key" ON "qm_items"("battalion_id", "name");
CREATE INDEX "qm_items_battalion_id_idx" ON "qm_items"("battalion_id");
CREATE INDEX "qm_movements_item_id_at_idx" ON "qm_movements"("item_id", "at");
CREATE INDEX "qm_movements_battalion_id_at_idx" ON "qm_movements"("battalion_id", "at");

ALTER TABLE "qm_items" ADD CONSTRAINT "qm_items_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "qm_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_movements" ADD CONSTRAINT "qm_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant isolation, same policy every battalion table has.
ALTER TABLE "qm_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_items" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
ALTER TABLE "qm_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_movements" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());

-- Append-only, enforced here and not just by leaving out the routes.
CREATE OR REPLACE FUNCTION "qm_movements_append_only"() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'qm_movements is append-only (attempted %)', TG_OP; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "qm_movements_no_update_delete"
  BEFORE UPDATE OR DELETE ON "qm_movements"
  FOR EACH ROW EXECUTE FUNCTION "qm_movements_append_only"();
