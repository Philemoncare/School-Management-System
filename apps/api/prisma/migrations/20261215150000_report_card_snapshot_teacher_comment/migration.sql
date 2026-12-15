-- Align report card subject snapshots with the Prisma schema column name.
-- Older databases may have the column created as "teacherComment" without @map.

ALTER TABLE "report_card_subject_snapshots" ADD COLUMN IF NOT EXISTS "teacher_comment" TEXT;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'report_card_subject_snapshots'
      AND column_name = 'teacherComment'
  ) THEN
    EXECUTE 'UPDATE "report_card_subject_snapshots" SET "teacher_comment" = "teacherComment" WHERE "teacher_comment" IS NULL AND "teacherComment" IS NOT NULL';
    EXECUTE 'ALTER TABLE "report_card_subject_snapshots" DROP COLUMN "teacherComment"';
  END IF;
END $$;
