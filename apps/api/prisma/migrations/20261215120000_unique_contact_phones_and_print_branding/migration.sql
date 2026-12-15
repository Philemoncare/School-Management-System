-- Teachers and guardians are contactable people: each must own a distinct
-- phone number. The columns stay nullable because historical records may not
-- have one yet, but a number, once present, is unique. Postgres treats NULLs
-- as distinct, so a plain unique index still allows many unknown numbers.
--
-- Normalise first so formats that only differ by separators ("053 698 4752",
-- "053-698-4752") collide correctly. A leading "+" is preserved; every other
-- non-digit is dropped. Existing duplicates must be merged before deploying
-- (apps/api/scripts/repair-duplicate-phones.mjs).

UPDATE "teachers"
SET "phone" =
  CASE WHEN btrim("phone") LIKE '+%' THEN '+' ELSE '' END
  || regexp_replace("phone", '[^0-9]', '', 'g')
WHERE "phone" IS NOT NULL
  AND "phone" <> CASE WHEN btrim("phone") LIKE '+%' THEN '+' ELSE '' END
      || regexp_replace("phone", '[^0-9]', '', 'g');

UPDATE "guardians"
SET "phone" =
  CASE WHEN btrim("phone") LIKE '+%' THEN '+' ELSE '' END
  || regexp_replace("phone", '[^0-9]', '', 'g')
WHERE "phone" IS NOT NULL
  AND "phone" <> CASE WHEN btrim("phone") LIKE '+%' THEN '+' ELSE '' END
      || regexp_replace("phone", '[^0-9]', '', 'g');

-- Treat an empty string as "no number" so it cannot block the unique index.
UPDATE "teachers" SET "phone" = NULL WHERE "phone" IS NOT NULL AND btrim("phone") IN ('', '+');
UPDATE "guardians" SET "phone" = NULL WHERE "phone" IS NOT NULL AND btrim("phone") IN ('', '+');

CREATE UNIQUE INDEX IF NOT EXISTS "teachers_phone_key" ON "teachers"("phone");
CREATE UNIQUE INDEX IF NOT EXISTS "guardians_phone_key" ON "guardians"("phone");

-- Branding for official printed documents: report cards carry the school
-- logo, the head teacher's signature and the student's portrait; student ID
-- cards use the same assets.
ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "signature_url" TEXT,
  ADD COLUMN IF NOT EXISTS "principal_name" TEXT;

ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "photo_url" TEXT;
