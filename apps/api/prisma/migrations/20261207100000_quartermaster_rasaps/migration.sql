-- אפסנאות step 5: which soldier is each company's רס"פ. An ordinary soldier of that company, named here; his equipment
-- is on the same signed forms as anyone's. One per company; the company is referenced by its code, as everywhere.
CREATE TABLE "qm_company_rasaps" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "company" TEXT NOT NULL,
    "soldier_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qm_company_rasaps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "qm_company_rasaps_battalion_id_company_key" ON "qm_company_rasaps"("battalion_id", "company");
CREATE INDEX "qm_company_rasaps_soldier_id_idx" ON "qm_company_rasaps"("soldier_id");
CREATE INDEX "qm_company_rasaps_battalion_id_idx" ON "qm_company_rasaps"("battalion_id");

ALTER TABLE "qm_company_rasaps" ADD CONSTRAINT "qm_company_rasaps_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_company_rasaps" ADD CONSTRAINT "qm_company_rasaps_battalion_id_company_fkey" FOREIGN KEY ("battalion_id", "company") REFERENCES "companies"("battalion_id", "code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qm_company_rasaps" ADD CONSTRAINT "qm_company_rasaps_soldier_id_fkey" FOREIGN KEY ("soldier_id") REFERENCES "soldiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "qm_company_rasaps" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "qm_company_rasaps" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
