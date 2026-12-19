-- Step 9: composite indexes for hot tenant-scoped queries and background workers.
-- Index-only migration: no tables, columns or rows are modified.

CREATE INDEX IF NOT EXISTS "admission_offers_school_status_idx" ON "admission_offers"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "announcements_school_status_created_idx" ON "announcements"("school_id", "status", "created_at");;

CREATE INDEX IF NOT EXISTS "assessments_school_class_status_idx" ON "assessments"("school_id", "class_id", "status");;

CREATE INDEX IF NOT EXISTS "audit_logs_school_created_idx" ON "audit_logs"("school_id", "created_at");;

CREATE INDEX IF NOT EXISTS "audit_logs_school_module_created_idx" ON "audit_logs"("school_id", "module", "created_at");;

CREATE INDEX IF NOT EXISTS "audit_logs_created_idx" ON "audit_logs"("created_at");;

CREATE INDEX IF NOT EXISTS "billing_runs_school_status_idx" ON "billing_runs"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "billing_runs_school_created_idx" ON "billing_runs"("school_id", "created_at");;

CREATE INDEX IF NOT EXISTS "class_assignments_class_due_idx" ON "class_assignments"("school_id", "class_id", "section_id", "status", "due_date");;

CREATE INDEX IF NOT EXISTS "class_assignments_teacher_status_idx" ON "class_assignments"("school_id", "teacher_id", "status");;

CREATE INDEX IF NOT EXISTS "class_subjects_school_class_section_idx" ON "class_subjects"("school_id", "class_id", "section_id");;

CREATE INDEX IF NOT EXISTS "comm_campaigns_school_status_created_idx" ON "communication_campaigns"("school_id", "status", "created_at");;

CREATE INDEX IF NOT EXISTS "conversations_school_last_message_idx" ON "conversations"("school_id", "last_message_at");;

CREATE INDEX IF NOT EXISTS "enrollments_school_class_section_status_idx" ON "enrollments"("school_id", "class_id", "section_id", "status");;

CREATE INDEX IF NOT EXISTS "enrollments_school_status_idx" ON "enrollments"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "exam_sessions_period_date_idx" ON "examination_sessions"("exam_period_id", "date");;

CREATE INDEX IF NOT EXISTS "exam_sessions_class_date_idx" ON "examination_sessions"("class_id", "date");;

CREATE INDEX IF NOT EXISTS "fee_structures_school_year_term_status_idx" ON "fee_structures"("school_id", "academic_year_id", "term_id", "status");;

CREATE INDEX IF NOT EXISTS "financial_adjustments_school_status_idx" ON "financial_adjustments"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "guardian_msg_recipients_message_status_idx" ON "guardian_message_recipients"("message_id", "status");;

CREATE INDEX IF NOT EXISTS "guardian_msg_recipients_user_idx" ON "guardian_message_recipients"("user_id");;

CREATE INDEX IF NOT EXISTS "invoices_school_status_due_idx" ON "invoices"("school_id", "status", "due_date");;

CREATE INDEX IF NOT EXISTS "invoices_school_student_status_idx" ON "invoices"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "leave_requests_school_status_idx" ON "leave_requests"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "leave_requests_school_teacher_status_idx" ON "leave_requests"("school_id", "teacher_id", "status");;

CREATE INDEX IF NOT EXISTS "leave_requests_school_staff_status_idx" ON "leave_requests"("school_id", "staff_id", "status");;

CREATE INDEX IF NOT EXISTS "ledger_entries_school_created_idx" ON "ledger_entries"("school_id", "created_at");;

CREATE INDEX IF NOT EXISTS "ledger_entries_school_student_created_idx" ON "ledger_entries"("school_id", "student_id", "created_at");;

CREATE INDEX IF NOT EXISTS "library_fines_school_status_idx" ON "library_fines"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "library_loans_school_status_due_idx" ON "library_loans"("school_id", "status", "due_date");;

CREATE INDEX IF NOT EXISTS "library_loans_membership_status_idx" ON "library_loans"("membership_id", "status");;

CREATE INDEX IF NOT EXISTS "library_reservations_school_status_idx" ON "library_reservations"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "message_read_status_user_read_idx" ON "message_read_status"("user_id", "is_read");;

CREATE INDEX IF NOT EXISTS "messages_conversation_created_idx" ON "messages"("conversation_id", "created_at");;

CREATE INDEX IF NOT EXISTS "notification_deliveries_status_channel_attempt_idx" ON "notification_deliveries"("status", "channel", "last_attempt_at");;

CREATE INDEX IF NOT EXISTS "notification_deliveries_status_failed_idx" ON "notification_deliveries"("status", "failed_at");;

CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications"("user_id", "created_at");;

CREATE INDEX IF NOT EXISTS "notifications_user_read_idx" ON "notifications"("user_id", "read_at");;

CREATE INDEX IF NOT EXISTS "notifications_school_created_idx" ON "notifications"("school_id", "created_at");;

CREATE INDEX IF NOT EXISTS "outbox_events_status_created_idx" ON "outbox_events"("status", "created_at");;

CREATE INDEX IF NOT EXISTS "overall_results_school_student_status_idx" ON "overall_results"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "overall_results_school_class_year_term_idx" ON "overall_results"("school_id", "class_id", "academic_year_id", "term_id", "status");;

CREATE INDEX IF NOT EXISTS "payments_school_status_date_idx" ON "payments"("school_id", "status", "payment_date");;

CREATE INDEX IF NOT EXISTS "platform_invoices_school_status_idx" ON "platform_invoices"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "platform_invoices_status_due_idx" ON "platform_invoices"("status", "due_date");;

CREATE INDEX IF NOT EXISTS "platform_payments_status_date_idx" ON "platform_payments"("status", "payment_date");;

CREATE INDEX IF NOT EXISTS "platform_payments_school_status_date_idx" ON "platform_payments"("school_id", "status", "payment_date");;

CREATE INDEX IF NOT EXISTS "refunds_school_status_idx" ON "refunds"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "report_cards_school_student_status_idx" ON "report_cards"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "report_cards_school_status_published_idx" ON "report_cards"("school_id", "status", "published_at");;

CREATE INDEX IF NOT EXISTS "report_executions_school_status_created_idx" ON "report_executions"("school_id", "status", "created_at");;

CREATE INDEX IF NOT EXISTS "school_memberships_school_status_idx" ON "school_memberships"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "school_subscriptions_status_period_end_idx" ON "school_subscriptions"("status", "current_period_end");;

CREATE INDEX IF NOT EXISTS "schools_status_created_idx" ON "schools"("status", "created_at");;

CREATE INDEX IF NOT EXISTS "schools_created_idx" ON "schools"("created_at");;

CREATE INDEX IF NOT EXISTS "security_incidents_school_status_detected_idx" ON "security_incidents"("school_id", "status", "detected_at");;

CREATE INDEX IF NOT EXISTS "sms_purchases_school_status_idx" ON "sms_credit_purchases"("school_id", "status");;

CREATE INDEX IF NOT EXISTS "sms_purchases_status_idx" ON "sms_credit_purchases"("status");;

CREATE INDEX IF NOT EXISTS "assessment_scores_school_student_status_idx" ON "student_assessment_scores"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "assessment_scores_school_assessment_status_idx" ON "student_assessment_scores"("school_id", "assessment_id", "status");;

CREATE INDEX IF NOT EXISTS "student_attendance_student_school_idx" ON "student_attendance"("student_id", "school_id");;

CREATE INDEX IF NOT EXISTS "student_attendance_school_created_idx" ON "student_attendance"("school_id", "created_at");;

CREATE INDEX IF NOT EXISTS "subject_results_school_student_status_idx" ON "subject_results"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "subject_results_school_year_term_status_idx" ON "subject_results"("school_id", "academic_year_id", "term_id", "status");;

CREATE INDEX IF NOT EXISTS "teacher_tasks_school_assignee_status_idx" ON "teacher_tasks"("school_id", "assigned_to_id", "status");;

CREATE INDEX IF NOT EXISTS "teacher_tasks_school_status_due_idx" ON "teacher_tasks"("school_id", "status", "due_date");;

CREATE INDEX IF NOT EXISTS "timetable_school_class_section_day_idx" ON "timetable_entries"("school_id", "class_id", "section_id", "day_of_week");;

CREATE INDEX IF NOT EXISTS "timetable_school_teacher_day_idx" ON "timetable_entries"("school_id", "teacher_id", "day_of_week");;

CREATE INDEX IF NOT EXISTS "transport_assignments_school_student_status_idx" ON "transport_assignments"("school_id", "student_id", "status");;

CREATE INDEX IF NOT EXISTS "transport_assignments_school_route_status_idx" ON "transport_assignments"("school_id", "route_id", "status");;

CREATE INDEX IF NOT EXISTS "transport_trips_school_date_idx" ON "transport_trips"("school_id", "date");;

CREATE INDEX IF NOT EXISTS "transport_trips_school_status_idx" ON "transport_trips"("school_id", "status");;
