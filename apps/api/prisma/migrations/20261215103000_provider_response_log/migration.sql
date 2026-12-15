-- Keep the provider's own answer with each delivery for the Super Admin
-- transaction log.
--
-- `provider_status` is the HTTP status Arkesel returned; `provider_response` is
-- the bounded, redacted response body. The adapter redacts the API key before
-- writing, so a credential can never land in these columns.

ALTER TABLE "notification_deliveries"
  ADD COLUMN IF NOT EXISTS "provider_status" INTEGER,
  ADD COLUMN IF NOT EXISTS "provider_response" TEXT;

ALTER TABLE "guardian_message_recipients"
  ADD COLUMN IF NOT EXISTS "provider_status" INTEGER,
  ADD COLUMN IF NOT EXISTS "provider_response" TEXT;
