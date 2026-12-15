-- Central Arkesel SMS account with per-school sender identities.
--
-- Every school sends through the single platform Arkesel credential. The
-- identity presented to recipients is the sender ID approved for that school
-- under the platform account. `brand_name` is the school's preferred display
-- name and is deliberately stored apart from the short approved sender ID so a
-- long brand name can never be sent to the gateway as if it were approved.

DO $$
BEGIN
  CREATE TYPE "SmsSenderStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "brand_name" TEXT,
  ADD COLUMN IF NOT EXISTS "sms_sender_id_requested" TEXT,
  ADD COLUMN IF NOT EXISTS "sms_sender_id" TEXT,
  ADD COLUMN IF NOT EXISTS "sms_sender_status" "SmsSenderStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "sms_sender_requested_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sms_sender_approved_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sms_sender_rejected_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "email_from_name" TEXT,
  ADD COLUMN IF NOT EXISTS "email_from_address" TEXT;

-- Record the identity actually used for every outbound SMS so a delivery can
-- be audited against the school that sent it.
ALTER TABLE "notification_deliveries"
  ADD COLUMN IF NOT EXISTS "sms_sender_id" TEXT;

ALTER TABLE "guardian_message_recipients"
  ADD COLUMN IF NOT EXISTS "sms_sender_id" TEXT;

CREATE INDEX IF NOT EXISTS "schools_sms_sender_status_idx"
  ON "schools" ("sms_sender_status");

CREATE INDEX IF NOT EXISTS "notification_deliveries_sms_sender_id_idx"
  ON "notification_deliveries" ("sms_sender_id");
