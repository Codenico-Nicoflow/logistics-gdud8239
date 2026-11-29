-- A company may have several רס"פים (the מפקדה does): one row per soldier, unique per company and soldier.
DROP INDEX "qm_company_rasaps_battalion_id_company_key";
CREATE UNIQUE INDEX "qm_company_rasaps_battalion_id_company_soldier_id_key" ON "qm_company_rasaps"("battalion_id", "company", "soldier_id");
