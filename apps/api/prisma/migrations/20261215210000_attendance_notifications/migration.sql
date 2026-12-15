-- Attendance notifications, guardian alert preferences and batched alerts.
ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "attendance_notify_in_app" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_notify_on_clock_in" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_notify_on_clock_out" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_notify_on_correction" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_notify_mode" TEXT NOT NULL DEFAULT 'IMMEDIATE',
  ADD COLUMN IF NOT EXISTS "attendance_notify_batch_time" TEXT DEFAULT '16:00',
  ADD COLUMN IF NOT EXISTS "attendance_notify_language" TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS "attendance_notify_multiple_guardians" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "guardians"
  ADD COLUMN IF NOT EXISTS "sms_alerts_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "email_alerts_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "in_app_alerts_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "preferred_language" TEXT;

ALTER TABLE "guardian_message_recipients"
  ADD COLUMN IF NOT EXISTS "student_id" TEXT,
  ADD COLUMN IF NOT EXISTS "attendance_id" TEXT,
  ADD COLUMN IF NOT EXISTS "attendance_event" TEXT,
  ADD COLUMN IF NOT EXISTS "dedup_key" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduled_for" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS "guardian_message_recipients_dedup_key_key"
  ON "guardian_message_recipients"("dedup_key");
CREATE INDEX IF NOT EXISTS "guardian_message_recipients_attendance_id_idx"
  ON "guardian_message_recipients"("attendance_id");
CREATE INDEX IF NOT EXISTS "guardian_message_recipients_student_id_idx"
  ON "guardian_message_recipients"("student_id");
CREATE INDEX IF NOT EXISTS "guardian_message_recipients_scheduled_for_idx"
  ON "guardian_message_recipients"("scheduled_for");
