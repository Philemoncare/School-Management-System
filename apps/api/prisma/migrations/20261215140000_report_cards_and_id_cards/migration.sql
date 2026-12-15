-- Report card branding/template/history support and student identity cards.

ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "motto" TEXT;
ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "stamp_url" TEXT;

ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "class_teacher_name" TEXT;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "head_teacher_name" TEXT;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "promotion_status" TEXT;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "next_class" TEXT;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "issue_date" TIMESTAMP(3);
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "template_snapshot" JSONB;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "school_snapshot" JSONB;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "approved_by_id" TEXT;
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "approved_at" TIMESTAMP(3);
ALTER TABLE "report_cards" ADD COLUMN IF NOT EXISTS "locked_at" TIMESTAMP(3);

ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "class_exercise_score" DOUBLE PRECISION;
ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "assignment_score" DOUBLE PRECISION;
ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "continuous_score" DOUBLE PRECISION;
ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "exam_score" DOUBLE PRECISION;
ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "total_score" DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS "report_card_templates" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "layout" TEXT NOT NULL DEFAULT 'CLASSIC',
    "primary_color" TEXT NOT NULL DEFAULT '#1F4D3A',
    "accent_color" TEXT NOT NULL DEFAULT '#C97B4A',
    "show_logo" BOOLEAN NOT NULL DEFAULT true,
    "show_motto" BOOLEAN NOT NULL DEFAULT true,
    "show_student_photo" BOOLEAN NOT NULL DEFAULT true,
    "show_attendance" BOOLEAN NOT NULL DEFAULT true,
    "show_position" BOOLEAN NOT NULL DEFAULT true,
    "show_promotion_status" BOOLEAN NOT NULL DEFAULT true,
    "show_class_teacher_remark" BOOLEAN NOT NULL DEFAULT true,
    "show_head_teacher_remark" BOOLEAN NOT NULL DEFAULT true,
    "show_subject_remarks" BOOLEAN NOT NULL DEFAULT true,
    "show_grading_key" BOOLEAN NOT NULL DEFAULT true,
    "show_signatures" BOOLEAN NOT NULL DEFAULT true,
    "show_stamp" BOOLEAN NOT NULL DEFAULT true,
    "footer_note" TEXT,
    "config" JSONB,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "report_card_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "report_card_templates_school_id_key" ON "report_card_templates"("school_id");
DO $$ BEGIN
  ALTER TABLE "report_card_templates" ADD CONSTRAINT "report_card_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "StudentIdCardStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED', 'REPLACED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "student_id_card_templates" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "orientation" TEXT NOT NULL DEFAULT 'PORTRAIT',
    "theme" TEXT NOT NULL DEFAULT 'FOREST',
    "show_logo" BOOLEAN NOT NULL DEFAULT true,
    "show_photo" BOOLEAN NOT NULL DEFAULT true,
    "show_qr" BOOLEAN NOT NULL DEFAULT true,
    "show_barcode" BOOLEAN NOT NULL DEFAULT true,
    "show_signature" BOOLEAN NOT NULL DEFAULT true,
    "show_stamp" BOOLEAN NOT NULL DEFAULT true,
    "show_motto" BOOLEAN NOT NULL DEFAULT true,
    "expiry_enabled" BOOLEAN NOT NULL DEFAULT false,
    "expiry_months" INTEGER NOT NULL DEFAULT 12,
    "signatory_name" TEXT,
    "back_note" TEXT,
    "config" JSONB,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "student_id_card_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "student_id_card_templates_school_id_key" ON "student_id_card_templates"("school_id");
DO $$ BEGIN
  ALTER TABLE "student_id_card_templates" ADD CONSTRAINT "student_id_card_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "student_id_cards" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "academic_year_id" TEXT,
    "card_number" TEXT NOT NULL,
    "verification_token" TEXT NOT NULL,
    "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiry_date" TIMESTAMP(3),
    "status" "StudentIdCardStatus" NOT NULL DEFAULT 'ACTIVE',
    "reprint_count" INTEGER NOT NULL DEFAULT 0,
    "last_reprint_reason" TEXT,
    "last_reprinted_at" TIMESTAMP(3),
    "template_snapshot" JSONB,
    "issued_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "student_id_cards_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "student_id_cards_verification_token_key" ON "student_id_cards"("verification_token");
CREATE UNIQUE INDEX IF NOT EXISTS "student_id_cards_school_id_card_number_key" ON "student_id_cards"("school_id", "card_number");
CREATE UNIQUE INDEX IF NOT EXISTS "student_id_cards_school_id_student_id_academic_year_id_key" ON "student_id_cards"("school_id", "student_id", "academic_year_id");
CREATE INDEX IF NOT EXISTS "student_id_cards_school_id_status_idx" ON "student_id_cards"("school_id", "status");
DO $$ BEGIN
  ALTER TABLE "student_id_cards" ADD CONSTRAINT "student_id_cards_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_id_cards" ADD CONSTRAINT "student_id_cards_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "student_id_cards" ADD CONSTRAINT "student_id_cards_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "student_id_card_reprints" (
    "id" TEXT NOT NULL,
    "card_id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "requested_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_id_card_reprints_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "student_id_card_reprints_school_id_idx" ON "student_id_card_reprints"("school_id");
DO $$ BEGIN
  ALTER TABLE "student_id_card_reprints" ADD CONSTRAINT "student_id_card_reprints_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "student_id_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
