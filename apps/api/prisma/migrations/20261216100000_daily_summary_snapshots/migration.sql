-- מסכם history: the day as it was when "סיים יום" was pressed. The live sheet is computed from today's signatures
-- and stock, so an old date read back would show today's numbers.
CREATE TABLE "daily_summary_snapshots" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "session_date" DATE NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "taken_by_name" TEXT NOT NULL,
    "is_correction" BOOLEAN NOT NULL DEFAULT false,
    "rows" JSONB NOT NULL,
    "item_count" INTEGER NOT NULL,
    "gap_count" INTEGER NOT NULL,
    "sent_to_slack" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "daily_summary_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "daily_summary_snapshots_battalion_id_session_date_idx" ON "daily_summary_snapshots"("battalion_id", "session_date");

ALTER TABLE "daily_summary_snapshots" ADD CONSTRAINT "daily_summary_snapshots_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_summary_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "daily_summary_snapshots" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
