-- Dual attendance (manual + fingerprint): policy, corrections, consent and sync logs.
ALTER TYPE "AttendanceSource" ADD VALUE IF NOT EXISTS 'SYSTEM';

ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "attendance_opening_time" TEXT DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS "attendance_closing_time" TEXT DEFAULT '15:00',
  ADD COLUMN IF NOT EXISTS "attendance_deadline_time" TEXT DEFAULT '10:00',
  ADD COLUMN IF NOT EXISTS "attendance_require_clock_in" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_require_clock_out" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_require_biometric_clock_out" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_auto_absent_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_teacher_can_correct_biometric" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_notify_guardians" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_notify_on_absent" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "attendance_notify_on_late" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_notify_sms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attendance_notify_email" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "biometric_data_retention_days" INTEGER NOT NULL DEFAULT 365;

ALTER TABLE "student_attendance"
  ADD COLUMN IF NOT EXISTS "manual_override" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "corrected_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "corrected_by" TEXT,
  ADD COLUMN IF NOT EXISTS "correction_reason" TEXT;

ALTER TABLE "biometric_devices"
  ADD COLUMN IF NOT EXISTS "last_sync_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_sync_status" TEXT DEFAULT 'IDLE',
  ADD COLUMN IF NOT EXISTS "last_error" TEXT,
  ADD COLUMN IF NOT EXISTS "last_error_at" TIMESTAMP(3);

ALTER TABLE "biometric_enrollments"
  ADD COLUMN IF NOT EXISTS "consent_reference" TEXT,
  ADD COLUMN IF NOT EXISTS "consent_confirmed_by" TEXT,
  ADD COLUMN IF NOT EXISTS "consent_confirmed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "retention_until" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "attendance_record_history" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "attendance_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "source" "AttendanceSource" NOT NULL,
  "actor_id" TEXT,
  "actor_role" TEXT,
  "reason" TEXT,
  "before" JSONB,
  "after" JSONB,
  "device_id" TEXT,
  "punch_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_record_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "attendance_record_history_school_id_attendance_id_created_at_idx"
  ON "attendance_record_history"("school_id", "attendance_id", "created_at");
CREATE INDEX IF NOT EXISTS "attendance_record_history_school_id_student_id_created_at_idx"
  ON "attendance_record_history"("school_id", "student_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "attendance_record_history" ADD CONSTRAINT "attendance_record_history_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "attendance_record_history" ADD CONSTRAINT "attendance_record_history_attendance_id_fkey"
    FOREIGN KEY ("attendance_id") REFERENCES "student_attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "biometric_sync_logs" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "device_id" TEXT,
  "event" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "transport" TEXT,
  "received" INTEGER NOT NULL DEFAULT 0,
  "processed" INTEGER NOT NULL DEFAULT 0,
  "unmatched" INTEGER NOT NULL DEFAULT 0,
  "ignored" INTEGER NOT NULL DEFAULT 0,
  "duplicates" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "message" TEXT,
  "ip_address" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "biometric_sync_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "biometric_sync_logs_school_id_created_at_idx"
  ON "biometric_sync_logs"("school_id", "created_at");
CREATE INDEX IF NOT EXISTS "biometric_sync_logs_device_id_created_at_idx"
  ON "biometric_sync_logs"("device_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "biometric_sync_logs" ADD CONSTRAINT "biometric_sync_logs_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "biometric_sync_logs" ADD CONSTRAINT "biometric_sync_logs_device_id_fkey"
    FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
