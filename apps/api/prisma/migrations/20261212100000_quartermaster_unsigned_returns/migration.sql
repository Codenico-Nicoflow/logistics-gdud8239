-- אפסנאות: taking equipment back is not signed for, as in the armory. A form that hands nothing over is kind RETURN
-- and may carry no signature; an ISSUE or UPDATE (which hands something over) still needs one.
ALTER TABLE "qm_forms" DROP CONSTRAINT "qm_forms_signed_unless_opening";
-- Compared as text on purpose, like the constraint it replaces.
ALTER TABLE "qm_forms" ADD CONSTRAINT "qm_forms_signed_unless_opening_or_return"
    CHECK ("kind"::text IN ('OPENING', 'RETURN') OR "signature_image" IS NOT NULL);
