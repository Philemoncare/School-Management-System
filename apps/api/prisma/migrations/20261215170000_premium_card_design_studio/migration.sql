ALTER TABLE "report_card_templates" ADD COLUMN IF NOT EXISTS "font_family" TEXT NOT NULL DEFAULT 'MODERN';
ALTER TABLE "report_card_templates" ALTER COLUMN "layout" SET DEFAULT 'EDITORIAL';

ALTER TABLE "student_id_card_templates" ADD COLUMN IF NOT EXISTS "layout" TEXT NOT NULL DEFAULT 'CREST';
ALTER TABLE "student_id_card_templates" ADD COLUMN IF NOT EXISTS "primary_color" TEXT;
ALTER TABLE "student_id_card_templates" ADD COLUMN IF NOT EXISTS "secondary_color" TEXT;
ALTER TABLE "student_id_card_templates" ADD COLUMN IF NOT EXISTS "font_family" TEXT NOT NULL DEFAULT 'MODERN';
ALTER TABLE "student_id_card_templates" ADD COLUMN IF NOT EXISTS "show_emergency_contact" BOOLEAN NOT NULL DEFAULT true;
