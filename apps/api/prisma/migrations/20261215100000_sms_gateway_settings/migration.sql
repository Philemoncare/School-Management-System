-- Central Arkesel gateway settings owned by the Super Admin.
--
-- The API key is stored encrypted (AES-256-GCM in the application layer); only
-- the last four characters are kept in clear so the dashboard can identify the
-- active key without exposing it. The balance columns cache the provider's own
-- wallet balance and are written only from a real Arkesel balance response.

CREATE TABLE IF NOT EXISTS "sms_gateway_settings" (
  "id" TEXT NOT NULL DEFAULT 'central',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "api_key_ciphertext" TEXT,
  "api_key_last4" TEXT,
  "sender_id" TEXT,
  "base_url" TEXT,
  "low_balance_threshold" INTEGER NOT NULL DEFAULT 50,
  "last_balance" INTEGER,
  "last_balance_at" TIMESTAMP(3),
  "last_balance_account" TEXT,
  "last_balance_error" TEXT,
  "updated_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sms_gateway_settings_pkey" PRIMARY KEY ("id")
);
