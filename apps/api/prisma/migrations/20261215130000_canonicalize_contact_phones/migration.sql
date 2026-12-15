-- Canonicalise existing contact numbers to match apps/api/src/common/utils/phone.ts:
-- Ghanaian local (0XXXXXXXXX) and 233XXXXXXXXX become +233XXXXXXXXX, other
-- international numbers keep a single leading "+". Conflicting duplicates that
-- would violate the existing unique indexes are cleared so an admin can re-enter
-- the correct number instead of the migration failing.

WITH normalized AS (
  SELECT
    id,
    CASE
      WHEN phone IS NULL OR btrim(phone) = '' THEN NULL
      WHEN regexp_replace(phone, '[^0-9]', '', 'g') ~ '^233[0-9]{9}$'
        THEN '+' || regexp_replace(phone, '[^0-9]', '', 'g')
      WHEN phone NOT LIKE '+%'
        AND regexp_replace(phone, '[^0-9]', '', 'g') ~ '^0[0-9]{9}$'
        THEN '+233' || substring(regexp_replace(phone, '[^0-9]', '', 'g') FROM 2)
      WHEN phone LIKE '+%'
        THEN '+' || NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), '')
      ELSE NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), '')
    END AS canonical
  FROM teachers
)
UPDATE teachers t
SET phone = n.canonical
FROM normalized n
WHERE t.id = n.id AND t.phone IS DISTINCT FROM n.canonical;

WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY phone ORDER BY updated_at, id) AS rn
  FROM teachers
  WHERE phone IS NOT NULL
)
UPDATE teachers t SET phone = NULL
FROM ranked r
WHERE t.id = r.id AND r.rn > 1;

WITH normalized AS (
  SELECT
    id,
    CASE
      WHEN phone IS NULL OR btrim(phone) = '' THEN NULL
      WHEN regexp_replace(phone, '[^0-9]', '', 'g') ~ '^233[0-9]{9}$'
        THEN '+' || regexp_replace(phone, '[^0-9]', '', 'g')
      WHEN phone NOT LIKE '+%'
        AND regexp_replace(phone, '[^0-9]', '', 'g') ~ '^0[0-9]{9}$'
        THEN '+233' || substring(regexp_replace(phone, '[^0-9]', '', 'g') FROM 2)
      WHEN phone LIKE '+%'
        THEN '+' || NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), '')
      ELSE NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), '')
    END AS canonical
  FROM guardians
)
UPDATE guardians g
SET phone = n.canonical
FROM normalized n
WHERE g.id = n.id AND g.phone IS DISTINCT FROM n.canonical;

WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY phone ORDER BY updated_at, id) AS rn
  FROM guardians
  WHERE phone IS NOT NULL
)
UPDATE guardians g SET phone = NULL
FROM ranked r
WHERE g.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "teachers_phone_key" ON "teachers"("phone");
CREATE UNIQUE INDEX IF NOT EXISTS "guardians_phone_key" ON "guardians"("phone");
