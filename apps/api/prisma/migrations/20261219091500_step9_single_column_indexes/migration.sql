-- Step 9 follow-up: foreign-key lookup indexes missed by a substring check.
-- Index-only migration: no tables, columns or rows are modified.

CREATE INDEX IF NOT EXISTS "school_memberships_user_idx" ON "school_memberships"("user_id");

CREATE INDEX IF NOT EXISTS "payments_student_idx" ON "payments"("student_id");

CREATE INDEX IF NOT EXISTS "platform_payments_subscription_idx" ON "platform_payments"("subscription_id");

CREATE INDEX IF NOT EXISTS "platform_invoices_subscription_idx" ON "platform_invoices"("subscription_id");

CREATE INDEX IF NOT EXISTS "notification_deliveries_notification_idx" ON "notification_deliveries"("notification_id");

CREATE INDEX IF NOT EXISTS "conversation_participants_user_idx" ON "conversation_participants"("user_id");

CREATE INDEX IF NOT EXISTS "library_loans_book_copy_idx" ON "library_loans"("book_copy_id");

CREATE INDEX IF NOT EXISTS "library_fines_membership_idx" ON "library_fines"("membership_id");

CREATE INDEX IF NOT EXISTS "library_fines_loan_idx" ON "library_fines"("loan_id");

CREATE INDEX IF NOT EXISTS "library_reservations_membership_idx" ON "library_reservations"("membership_id");

CREATE INDEX IF NOT EXISTS "library_reservations_book_idx" ON "library_reservations"("book_id");

CREATE INDEX IF NOT EXISTS "financial_adjustments_student_idx" ON "financial_adjustments"("student_id");

CREATE INDEX IF NOT EXISTS "refunds_payment_idx" ON "refunds"("payment_id");

CREATE INDEX IF NOT EXISTS "admission_offers_application_idx" ON "admission_offers"("application_id");
