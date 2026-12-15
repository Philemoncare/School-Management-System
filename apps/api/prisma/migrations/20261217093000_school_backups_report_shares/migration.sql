-- CreateTable
CREATE TABLE IF NOT EXISTS "school_backups" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "requested_by_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "current_stage" TEXT,
    "filename" TEXT,
    "stage_log" JSONB,
    "counts" JSONB,
    "size_bytes" INTEGER,
    "checksum_sha256" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "school_backups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "school_backups_school_id_created_at_idx" ON "school_backups"("school_id", "created_at");

-- CreateTable
CREATE TABLE IF NOT EXISTS "report_shares" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "academic_year_id" TEXT,
    "term_id" TEXT,
    "period" TEXT NOT NULL DEFAULT 'TERM',
    "from_date" TIMESTAMP(3),
    "to_date" TIMESTAMP(3),
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "recipient_summary" JSONB,
    "delivery" JSONB,
    "snapshot" JSONB,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "last_viewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "report_shares_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "report_shares_token_key" ON "report_shares"("token");
CREATE INDEX IF NOT EXISTS "report_shares_school_id_student_id_idx" ON "report_shares"("school_id", "student_id");
