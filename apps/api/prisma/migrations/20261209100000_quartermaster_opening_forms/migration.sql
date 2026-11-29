-- אפסנאות step 7: the Excel import records what each soldier already held as an OPENING form. It is the one form
-- nobody signed, so its signature may be empty; every other kind still needs one.
ALTER TYPE "QmFormKind" ADD VALUE 'OPENING';

ALTER TABLE "qm_forms" ALTER COLUMN "signature_image" DROP NOT NULL;
-- Compared as text on purpose: a value added to an enum cannot be used in the transaction that adds it.
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_signed_unless_opening"
    CHECK ("kind"::text = 'OPENING' OR "signature_image" IS NOT NULL);
