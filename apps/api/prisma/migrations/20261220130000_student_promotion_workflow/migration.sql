-- Academic Fix 06: Student promotion, repetition and class progression.
-- Additive and non-destructive: existing enrollments, results and report cards
-- are preserved; promotions are recorded in a dedicated history table.

DO $$ BEGIN
  CREATE TYPE "PromotionOutcome" AS ENUM ('PROMOTED', 'REPEATED', 'GRADUATED', 'WITHDRAWN', 'TRANSFERRED', 'PENDING_REVIEW');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "PromotionRecordStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'EXCLUDED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "promotion_policies"
  ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "promotion_policies_school_active_idx"
  ON "promotion_policies" ("school_id", "is_active");

CREATE TABLE IF NOT EXISTS "student_promotions" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "from_academic_year_id" TEXT NOT NULL,
  "to_academic_year_id" TEXT NOT NULL,
  "from_enrollment_id" TEXT NOT NULL,
  "from_class_id" TEXT NOT NULL,
  "from_section_id" TEXT,
  "to_enrollment_id" TEXT,
  "to_class_id" TEXT,
  "to_section_id" TEXT,
  "outcome" "PromotionOutcome" NOT NULL,
  "status" "PromotionRecordStatus" NOT NULL DEFAULT 'COMPLETED',
  "reason" TEXT,
  "average_percentage" DOUBLE PRECISION,
  "report_card_id" TEXT,
  "policy_id" TEXT,
  "processed_by_id" TEXT,
  "processed_at" TIMESTAMP(3),
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_promotions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_promotions_from_enrollment_id_key"
  ON "student_promotions" ("from_enrollment_id");
CREATE UNIQUE INDEX IF NOT EXISTS "student_promotions_to_enrollment_id_key"
  ON "student_promotions" ("to_enrollment_id");
CREATE UNIQUE INDEX IF NOT EXISTS "student_promotions_student_transition_key"
  ON "student_promotions" ("student_id", "from_academic_year_id", "to_academic_year_id");
CREATE INDEX IF NOT EXISTS "student_promotions_school_from_to_idx"
  ON "student_promotions" ("school_id", "from_academic_year_id", "to_academic_year_id");
CREATE INDEX IF NOT EXISTS "student_promotions_school_id_status_idx"
  ON "student_promotions" ("school_id", "status");

DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_from_academic_year_id_fkey"
    FOREIGN KEY ("from_academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_to_academic_year_id_fkey"
    FOREIGN KEY ("to_academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_from_enrollment_id_fkey"
    FOREIGN KEY ("from_enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_to_enrollment_id_fkey"
    FOREIGN KEY ("to_enrollment_id") REFERENCES "enrollments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_from_class_id_fkey"
    FOREIGN KEY ("from_class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_to_class_id_fkey"
    FOREIGN KEY ("to_class_id") REFERENCES "classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_from_section_id_fkey"
    FOREIGN KEY ("from_section_id") REFERENCES "sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_to_section_id_fkey"
    FOREIGN KEY ("to_section_id") REFERENCES "sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_report_card_id_fkey"
    FOREIGN KEY ("report_card_id") REFERENCES "report_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_promotions" ADD CONSTRAINT "student_promotions_policy_id_fkey"
    FOREIGN KEY ("policy_id") REFERENCES "promotion_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
