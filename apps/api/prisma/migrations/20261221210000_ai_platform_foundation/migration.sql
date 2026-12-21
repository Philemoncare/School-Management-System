-- Phase 8 P0: Central AI intelligence platform foundation.
-- Idempotent by design: safe to re-run. Status/role columns are strings so
-- later additions never require ALTER TYPE. Credentials are sealed before
-- storage; nothing here holds plaintext provider keys.

CREATE TABLE IF NOT EXISTS "ai_provider_configs" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "base_url" TEXT,
    "secret_sealed" TEXT,
    "secret_last4" TEXT,
    "default_headers" JSONB,
    "options" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "last_probe_at" TIMESTAMP(3),
    "last_probe_status" TEXT,
    "last_probe_error" TEXT,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_provider_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_provider_configs_label_key" ON "ai_provider_configs"("label");
CREATE INDEX IF NOT EXISTS "ai_provider_configs_enabled_priority_idx" ON "ai_provider_configs"("enabled", "priority");

CREATE TABLE IF NOT EXISTS "ai_models" (
    "id" TEXT NOT NULL,
    "provider_config_id" TEXT NOT NULL,
    "provider_model_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "context_window" INTEGER,
    "max_output_tokens" INTEGER,
    "input_cost_micros_per_1k" INTEGER NOT NULL DEFAULT 0,
    "output_cost_micros_per_1k" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "capabilities" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_models_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_models_provider_config_id_provider_model_id_key" ON "ai_models"("provider_config_id", "provider_model_id");
CREATE INDEX IF NOT EXISTS "ai_models_enabled_idx" ON "ai_models"("enabled");

CREATE TABLE IF NOT EXISTS "ai_task_routes" (
    "id" TEXT NOT NULL,
    "task_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "primary_model_id" TEXT,
    "fallback_model_id" TEXT,
    "required_feature" TEXT,
    "allowed_roles" JSONB,
    "risk_ceiling" TEXT NOT NULL DEFAULT 'READ',
    "temperature" DOUBLE PRECISION,
    "max_output_tokens" INTEGER,
    "timeout_ms" INTEGER,
    "limits" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_task_routes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_task_routes_task_key_key" ON "ai_task_routes"("task_key");
CREATE INDEX IF NOT EXISTS "ai_task_routes_enabled_idx" ON "ai_task_routes"("enabled");

CREATE TABLE IF NOT EXISTS "ai_platform_settings" (
    "id" TEXT NOT NULL,
    "platform_enabled" BOOLEAN NOT NULL DEFAULT true,
    "default_daily_request_limit" INTEGER,
    "default_monthly_cost_budget_micros" INTEGER,
    "max_tool_rounds" INTEGER,
    "request_timeout_ms" INTEGER,
    "retention_days" INTEGER,
    "options" JSONB,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_platform_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ai_school_configs" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "allowed_task_keys" JSONB,
    "allowed_roles" JSONB,
    "daily_request_limit" INTEGER,
    "monthly_request_limit" INTEGER,
    "monthly_cost_budget_micros" INTEGER,
    "extra_options" JSONB,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_school_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_school_configs_school_id_key" ON "ai_school_configs"("school_id");

CREATE TABLE IF NOT EXISTS "ai_usage_records" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "user_id" TEXT,
    "conversation_id" TEXT,
    "run_id" TEXT,
    "task_key" TEXT NOT NULL,
    "provider_config_id" TEXT,
    "model_id" TEXT,
    "provider_model_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "latency_ms" INTEGER,
    "error_message" TEXT,
    "period_key" TEXT NOT NULL,
    "request_meta" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reconciled_at" TIMESTAMP(3),

    CONSTRAINT "ai_usage_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_usage_records_school_id_created_at_idx" ON "ai_usage_records"("school_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_usage_records_school_id_period_key_idx" ON "ai_usage_records"("school_id", "period_key");
CREATE INDEX IF NOT EXISTS "ai_usage_records_run_id_idx" ON "ai_usage_records"("run_id");
CREATE INDEX IF NOT EXISTS "ai_usage_records_status_idx" ON "ai_usage_records"("status");

CREATE TABLE IF NOT EXISTS "ai_usage_periods" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "request_count" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_usage_periods_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_usage_periods_school_id_period_key_key" ON "ai_usage_periods"("school_id", "period_key");

CREATE TABLE IF NOT EXISTS "ai_conversations" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT,
    "task_key" TEXT NOT NULL DEFAULT 'assistant',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "model_id" TEXT,
    "message_count" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_conversations_school_id_user_id_updated_at_idx" ON "ai_conversations"("school_id", "user_id", "updated_at");

CREATE TABLE IF NOT EXISTS "ai_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tool_name" TEXT,
    "token_count" INTEGER,
    "meta" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_messages_conversation_id_created_at_idx" ON "ai_messages"("conversation_id", "created_at");

CREATE TABLE IF NOT EXISTS "ai_runs" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT,
    "task_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "model_id" TEXT,
    "provider_config_id" TEXT,
    "tool_rounds" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "error_message" TEXT,
    "meta" JSONB,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_runs_school_id_started_at_idx" ON "ai_runs"("school_id", "started_at");
CREATE INDEX IF NOT EXISTS "ai_runs_conversation_id_idx" ON "ai_runs"("conversation_id");

CREATE TABLE IF NOT EXISTS "ai_tool_invocations" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "risk_level" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "args" JSONB,
    "result_summary" TEXT,
    "duration_ms" INTEGER,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_tool_invocations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_tool_invocations_run_id_idx" ON "ai_tool_invocations"("run_id");
CREATE INDEX IF NOT EXISTS "ai_tool_invocations_school_id_created_at_idx" ON "ai_tool_invocations"("school_id", "created_at");

CREATE TABLE IF NOT EXISTS "ai_action_proposals" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "run_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "risk_level" TEXT NOT NULL DEFAULT 'WRITE',
    "summary" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "executed_at" TIMESTAMP(3),
    "result" JSONB,
    "error_message" TEXT,
    "rejection_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_action_proposals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_action_proposals_school_id_idempotency_key_key" ON "ai_action_proposals"("school_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "ai_action_proposals_school_id_status_expires_at_idx" ON "ai_action_proposals"("school_id", "status", "expires_at");
CREATE INDEX IF NOT EXISTS "ai_action_proposals_run_id_idx" ON "ai_action_proposals"("run_id");

CREATE TABLE IF NOT EXISTS "ai_feedback" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "run_id" TEXT,
    "message_id" TEXT,
    "rating" TEXT NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_feedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_feedback_school_id_created_at_idx" ON "ai_feedback"("school_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_feedback_run_id_idx" ON "ai_feedback"("run_id");

-- Foreign keys (drop-then-add keeps this re-runnable).

ALTER TABLE "ai_models" DROP CONSTRAINT IF EXISTS "ai_models_provider_config_id_fkey";
ALTER TABLE "ai_models" ADD CONSTRAINT "ai_models_provider_config_id_fkey" FOREIGN KEY ("provider_config_id") REFERENCES "ai_provider_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_task_routes" DROP CONSTRAINT IF EXISTS "ai_task_routes_primary_model_id_fkey";
ALTER TABLE "ai_task_routes" ADD CONSTRAINT "ai_task_routes_primary_model_id_fkey" FOREIGN KEY ("primary_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_task_routes" DROP CONSTRAINT IF EXISTS "ai_task_routes_fallback_model_id_fkey";
ALTER TABLE "ai_task_routes" ADD CONSTRAINT "ai_task_routes_fallback_model_id_fkey" FOREIGN KEY ("fallback_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_usage_records" DROP CONSTRAINT IF EXISTS "ai_usage_records_provider_config_id_fkey";
ALTER TABLE "ai_usage_records" ADD CONSTRAINT "ai_usage_records_provider_config_id_fkey" FOREIGN KEY ("provider_config_id") REFERENCES "ai_provider_configs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_messages" DROP CONSTRAINT IF EXISTS "ai_messages_conversation_id_fkey";
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_runs" DROP CONSTRAINT IF EXISTS "ai_runs_conversation_id_fkey";
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_tool_invocations" DROP CONSTRAINT IF EXISTS "ai_tool_invocations_run_id_fkey";
ALTER TABLE "ai_tool_invocations" ADD CONSTRAINT "ai_tool_invocations_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "ai_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed the singleton settings row and the always-safe platform task route set.
INSERT INTO "ai_platform_settings" ("id", "updated_at") VALUES ('platform', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
