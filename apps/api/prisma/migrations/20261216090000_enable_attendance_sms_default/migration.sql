-- Attendance SMS was off by default, so marking a student present never
-- produced an SMS even when the school had a central sender ID and credits.
ALTER TABLE "schools" ALTER COLUMN "attendance_notify_sms" SET DEFAULT true;
UPDATE "schools" SET "attendance_notify_sms" = true WHERE "attendance_notify_sms" = false;
