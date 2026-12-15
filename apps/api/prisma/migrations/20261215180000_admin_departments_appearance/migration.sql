-- School-specific dashboard appearance/branding and department management.

ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "background_image" TEXT,
  ADD COLUMN IF NOT EXISTS "background_position" TEXT NOT NULL DEFAULT 'center',
  ADD COLUMN IF NOT EXISTS "background_overlay" INTEGER NOT NULL DEFAULT 78,
  ADD COLUMN IF NOT EXISTS "primary_color" TEXT DEFAULT '#174d3c',
  ADD COLUMN IF NOT EXISTS "secondary_color" TEXT DEFAULT '#c66a4a';

DO $$ BEGIN
  CREATE TYPE "DepartmentType" AS ENUM ('ACADEMIC', 'ADMINISTRATIVE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "departments"
  ADD COLUMN IF NOT EXISTS "type" "DepartmentType" NOT NULL DEFAULT 'ACADEMIC',
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "subjects"
  ADD COLUMN IF NOT EXISTS "department_id" TEXT;

ALTER TABLE "classes"
  ADD COLUMN IF NOT EXISTS "department_id" TEXT;

CREATE INDEX IF NOT EXISTS "departments_school_id_is_active_idx" ON "departments"("school_id", "is_active");
CREATE INDEX IF NOT EXISTS "subjects_school_id_department_id_idx" ON "subjects"("school_id", "department_id");
CREATE INDEX IF NOT EXISTS "classes_school_id_department_id_idx" ON "classes"("school_id", "department_id");

DO $$ BEGIN
  ALTER TABLE "subjects" ADD CONSTRAINT "subjects_department_id_fkey"
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "classes" ADD CONSTRAINT "classes_department_id_fkey"
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
