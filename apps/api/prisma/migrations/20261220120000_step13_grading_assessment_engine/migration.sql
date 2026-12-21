-- Step 13: Grading & Assessment Engine rebuild (additive, non-destructive).
-- Existing grading scales, assessments, scores, published results and report
-- cards are preserved. New columns are nullable or have safe defaults.

ALTER TYPE "ResultStatus" ADD VALUE IF NOT EXISTS 'SUBMITTED';

-- Grading policies: educational-level / programme / class / subject / period scoping.
ALTER TABLE "grading_policies"
  ADD COLUMN IF NOT EXISTS "status" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "framework" TEXT,
  ADD COLUMN IF NOT EXISTS "preset_code" TEXT,
  ADD COLUMN IF NOT EXISTS "education_level" TEXT,
  ADD COLUMN IF NOT EXISTS "programme" TEXT,
  ADD COLUMN IF NOT EXISTS "class_id" TEXT,
  ADD COLUMN IF NOT EXISTS "subject_id" TEXT,
  ADD COLUMN IF NOT EXISTS "academic_year_id" TEXT,
  ADD COLUMN IF NOT EXISTS "term_id" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "updated_by" TEXT;

CREATE INDEX IF NOT EXISTS "grading_policies_school_status_default_idx"
  ON "grading_policies" ("school_id", "status", "is_default");

-- Grading scales: level / programme scope and default flag.
ALTER TABLE "grading_scales"
  ADD COLUMN IF NOT EXISTS "education_level" TEXT,
  ADD COLUMN IF NOT EXISTS "programme" TEXT,
  ADD COLUMN IF NOT EXISTS "is_default" BOOLEAN NOT NULL DEFAULT false;

-- Grade bands: pass/fail, classification and description metadata.
ALTER TABLE "grade_bands"
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "classification" TEXT,
  ADD COLUMN IF NOT EXISTS "is_pass" BOOLEAN NOT NULL DEFAULT false;

-- Assessment workflow + structure link.
ALTER TABLE "assessments"
  ADD COLUMN IF NOT EXISTS "review_notes" TEXT,
  ADD COLUMN IF NOT EXISTS "returned_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "submitted_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewed_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approved_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "approved_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "assessment_structure_id" TEXT;

ALTER TABLE "assessment_components"
  ADD COLUMN IF NOT EXISTS "compulsory" BOOLEAN NOT NULL DEFAULT true;

-- Subject credits/units used by GPA/CGPA calculation.
ALTER TABLE "subjects"
  ADD COLUMN IF NOT EXISTS "credits" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "programme" TEXT,
  ADD COLUMN IF NOT EXISTS "gpa_eligible" BOOLEAN NOT NULL DEFAULT true;

-- Subject results: authoritative snapshot, components breakdown and incomplete flag.
ALTER TABLE "subject_results"
  ADD COLUMN IF NOT EXISTS "grading_policy_id" TEXT,
  ADD COLUMN IF NOT EXISTS "grading_scale_id" TEXT,
  ADD COLUMN IF NOT EXISTS "policy_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "calculation_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "components" JSONB,
  ADD COLUMN IF NOT EXISTS "is_incomplete" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "missing_components" JSONB,
  ADD COLUMN IF NOT EXISTS "classification" TEXT,
  ADD COLUMN IF NOT EXISTS "credits" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "reviewed_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "approved_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "returned_reason" TEXT;

-- Overall results: GPA/CGPA/classification and snapshot fields.
ALTER TABLE "overall_results"
  ADD COLUMN IF NOT EXISTS "grading_policy_id" TEXT,
  ADD COLUMN IF NOT EXISTS "policy_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "calculation_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "is_incomplete" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "cgpa" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "credits_attempted" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "credits_earned" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "classification" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewed_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "approved_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "returned_reason" TEXT;

-- Report cards: policy snapshot, incomplete flag, classification and credits.
ALTER TABLE "report_cards"
  ADD COLUMN IF NOT EXISTS "policy_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "is_incomplete" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "classification" TEXT,
  ADD COLUMN IF NOT EXISTS "cgpa" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "credits_attempted" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "credits_earned" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "reviewed_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "published_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "returned_reason" TEXT;

ALTER TABLE "report_card_subject_snapshots"
  ADD COLUMN IF NOT EXISTS "credits" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "is_incomplete" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "classification" TEXT,
  ADD COLUMN IF NOT EXISTS "components" JSONB,
  ADD COLUMN IF NOT EXISTS "policy_snapshot" JSONB;

-- Correction requests: store reviewer comments and previous authoritative snapshot.
ALTER TABLE "result_correction_requests"
  ADD COLUMN IF NOT EXISTS "review_comments" TEXT,
  ADD COLUMN IF NOT EXISTS "previous_result_snapshot" JSONB;

-- Platform grading presets (managed by Super Admin; schools receive copies).
CREATE TABLE IF NOT EXISTS "grading_presets" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "education_level" TEXT NOT NULL,
  "framework" TEXT,
  "country" TEXT NOT NULL DEFAULT 'GH',
  "description" TEXT,
  "grade_bands" JSONB NOT NULL,
  "calculation_rules" JSONB,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by" TEXT,
  "updated_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "grading_presets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "grading_presets_code_key" ON "grading_presets" ("code");
CREATE INDEX IF NOT EXISTS "grading_presets_level_active_idx" ON "grading_presets" ("education_level", "is_active");

-- School-level configurable assessment structures.
CREATE TABLE IF NOT EXISTS "assessment_structures" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "education_level" TEXT,
  "academic_year_id" TEXT,
  "term_id" TEXT,
  "class_id" TEXT,
  "subject_id" TEXT,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "components" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "assessment_structures_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "assessment_structures_school_id_code_key"
  ON "assessment_structures" ("school_id", "code");
CREATE INDEX IF NOT EXISTS "assessment_structures_school_active_default_idx"
  ON "assessment_structures" ("school_id", "is_active", "is_default");
ALTER TABLE "assessment_structures"
  ADD CONSTRAINT "assessment_structures_school_id_fkey"
  FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
