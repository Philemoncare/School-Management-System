-- Stage 2: versionable prompt management for the central AI gateway.
-- Idempotent: safe to re-run. No school data is touched.

CREATE TABLE IF NOT EXISTS "ai_prompt_templates" (
    "id" TEXT NOT NULL,
    "prompt_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "system_prompt" TEXT NOT NULL,
    "user_template" TEXT,
    "output_schema" JSONB,
    "variables" JSONB,
    "max_chars" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_prompt_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_prompt_templates_prompt_key_version_key" ON "ai_prompt_templates"("prompt_key", "version");
CREATE INDEX IF NOT EXISTS "ai_prompt_templates_prompt_key_active_idx" ON "ai_prompt_templates"("prompt_key", "active");
