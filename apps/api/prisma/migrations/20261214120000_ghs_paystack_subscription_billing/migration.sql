-- GHS-only platform billing + Paystack MoMo transaction support.
--
-- Canonical money is stored as integer pesewas (`*_pesewas` columns). The
-- legacy Decimal columns (`amount`, `total`, ...) are kept as mirrored
-- major-unit values for backwards compatibility and are always written from
-- the integer pesewas value.
--
-- Existing USD rows are converted to GHS at 15.00 GHS per USD (the documented
-- migration rate for the demo/test records present at migration time). This
-- is a real conversion, not a symbol swap.

-- 0. Pending lifecycle state for subscriptions awaiting a first/renewal payment
ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'PENDING';

-- 1. SubscriptionPlan management fields
ALTER TABLE "subscription_plans"
  ADD COLUMN IF NOT EXISTS "duration_days" INTEGER,
  ADD COLUMN IF NOT EXISTS "student_capacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "staff_capacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "grace_period_days" INTEGER,
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

-- 2. SubscriptionPricing canonical pesewas
ALTER TABLE "subscription_pricing"
  ADD COLUMN IF NOT EXISTS "amount_pesewas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subscription_pricing" ALTER COLUMN "currency" SET DEFAULT 'GHS';

UPDATE "subscription_pricing"
SET
  "amount_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
    ELSE ROUND("amount" * 15 * 100)::INTEGER
  END,
  "amount" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
      ELSE ROUND("amount" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "currency" = 'GHS';

-- 3. SchoolSubscription lifecycle fields
ALTER TABLE "school_subscriptions"
  ADD COLUMN IF NOT EXISTS "grace_period_days" INTEGER,
  ADD COLUMN IF NOT EXISTS "last_reminder_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reminder_stage" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduled_change_kind" TEXT;

-- 4. PlatformInvoice snapshot + pesewas
ALTER TABLE "platform_invoices"
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "billing_period_start" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "billing_period_end" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "subtotal_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tax_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "total_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paid_pesewas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "platform_invoices" ALTER COLUMN "currency" SET DEFAULT 'GHS';

UPDATE "platform_invoices"
SET
  "subtotal_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("subtotal" * 100)::INTEGER
    ELSE ROUND("subtotal" * 15 * 100)::INTEGER
  END,
  "discount_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("discount" * 100)::INTEGER
    ELSE ROUND("discount" * 15 * 100)::INTEGER
  END,
  "tax_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("tax" * 100)::INTEGER
    ELSE ROUND("tax" * 15 * 100)::INTEGER
  END,
  "total_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("total" * 100)::INTEGER
    ELSE ROUND("total" * 15 * 100)::INTEGER
  END,
  "subtotal" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("subtotal" * 100)::INTEGER
      ELSE ROUND("subtotal" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "discount" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("discount" * 100)::INTEGER
      ELSE ROUND("discount" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "tax" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("tax" * 100)::INTEGER
      ELSE ROUND("tax" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "total" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("total" * 100)::INTEGER
      ELSE ROUND("total" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "currency" = 'GHS';

UPDATE "platform_invoices"
SET "tax" = "tax_pesewas" / 100.0,
    "paid_pesewas" = CASE
      WHEN "status" = 'PAID' THEN "total_pesewas"
      ELSE 0
    END;

-- 5. PlatformPayment Paystack transaction metadata
ALTER TABLE "platform_payments"
  ADD COLUMN IF NOT EXISTS "amount_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'TEST',
  ADD COLUMN IF NOT EXISTS "channel" TEXT,
  ADD COLUMN IF NOT EXISTS "momo_provider" TEXT,
  ADD COLUMN IF NOT EXISTS "payer_email" TEXT,
  ADD COLUMN IF NOT EXISTS "momo_number" TEXT,
  ADD COLUMN IF NOT EXISTS "authorization_code" TEXT,
  ADD COLUMN IF NOT EXISTS "gateway_response" JSONB,
  ADD COLUMN IF NOT EXISTS "verified_amount_pesewas" INTEGER,
  ADD COLUMN IF NOT EXISTS "verified_currency" TEXT,
  ADD COLUMN IF NOT EXISTS "failure_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "initiated_by" TEXT;
ALTER TABLE "platform_payments" ALTER COLUMN "currency" SET DEFAULT 'GHS';

UPDATE "platform_payments"
SET
  "amount_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
    ELSE ROUND("amount" * 15 * 100)::INTEGER
  END,
  "amount" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
      ELSE ROUND("amount" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "currency" = 'GHS';

-- 6. SubscriptionCredit pesewas
ALTER TABLE "subscription_credits"
  ADD COLUMN IF NOT EXISTS "amount_pesewas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remaining_pesewas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subscription_credits" ALTER COLUMN "currency" SET DEFAULT 'GHS';

UPDATE "subscription_credits"
SET
  "amount_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
    ELSE ROUND("amount" * 15 * 100)::INTEGER
  END,
  "remaining_pesewas" = CASE
    WHEN UPPER("currency") = 'GHS' THEN ROUND("remaining_amount" * 100)::INTEGER
    ELSE ROUND("remaining_amount" * 15 * 100)::INTEGER
  END,
  "amount" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("amount" * 100)::INTEGER
      ELSE ROUND("amount" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "remaining_amount" = (
    CASE
      WHEN UPPER("currency") = 'GHS' THEN ROUND("remaining_amount" * 100)::INTEGER
      ELSE ROUND("remaining_amount" * 15 * 100)::INTEGER
    END
  ) / 100.0,
  "currency" = 'GHS';

-- 7. SMS platform add-ons also GHS
ALTER TABLE "sms_packages" ALTER COLUMN "currency" SET DEFAULT 'GHS';
UPDATE "sms_packages"
SET
  "price" = CASE
    WHEN UPPER("currency") = 'GHS' THEN "price"
    ELSE ROUND("price" * 15 * 100) / 100.0
  END,
  "currency" = 'GHS';
ALTER TABLE "sms_credit_purchases" ALTER COLUMN "currency" SET DEFAULT 'GHS';
UPDATE "sms_credit_purchases"
SET
  "amount" = CASE
    WHEN UPPER("currency") = 'GHS' THEN "amount"
    ELSE ROUND("amount" * 15 * 100) / 100.0
  END,
  "currency" = 'GHS';

-- 8. Idempotent webhook event log
CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
  "event_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "reference" TEXT,
  "payload" JSONB NOT NULL,
  "signature_valid" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "error" TEXT,
  "processed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhook_events_event_id_key"
  ON "payment_webhook_events"("event_id");
