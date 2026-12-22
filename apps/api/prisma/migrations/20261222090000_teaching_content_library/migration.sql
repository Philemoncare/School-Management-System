-- Teaching Content Library (Stage 3)
-- Idempotent: safe to re-run. Applied via scripts/apply-manual-migration.cjs
-- and recorded in "_schoolma_manual_migrations".
-- ID columns are text to match the platform-wide convention (Prisma @default(uuid())).

-- Hierarchical curriculum topics per subject (topics + subtopics).
CREATE TABLE IF NOT EXISTS "teaching_topics" (
  "id" text NOT NULL,
  "school_id" text NOT NULL,
  "subject_id" text NOT NULL,
  "parent_id" text,
  "name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "teaching_topics_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "teaching_topics_root_name_key"
  ON "teaching_topics" ("school_id", "subject_id", lower("name"))
  WHERE "parent_id" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "teaching_topics_child_name_key"
  ON "teaching_topics" ("school_id", "parent_id", lower("name"));

CREATE INDEX IF NOT EXISTS "teaching_topics_school_subject_idx"
  ON "teaching_topics" ("school_id", "subject_id");

DO $$
BEGIN
  ALTER TABLE "teaching_topics" DROP CONSTRAINT IF EXISTS "teaching_topics_school_id_fkey";
  ALTER TABLE "teaching_topics" ADD CONSTRAINT "teaching_topics_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_topics" DROP CONSTRAINT IF EXISTS "teaching_topics_subject_id_fkey";
  ALTER TABLE "teaching_topics" ADD CONSTRAINT "teaching_topics_subject_id_fkey"
    FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_topics" DROP CONSTRAINT IF EXISTS "teaching_topics_parent_id_fkey";
  ALTER TABLE "teaching_topics" ADD CONSTRAINT "teaching_topics_parent_id_fkey"
    FOREIGN KEY ("parent_id") REFERENCES "teaching_topics"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Library documents: uploaded files (via the central storage module) or
-- pasted text. raw_text holds the canonical full text once parsed/pasted.
CREATE TABLE IF NOT EXISTS "teaching_documents" (
  "id" text NOT NULL,
  "school_id" text NOT NULL,
  "created_by_id" text,
  "title" text NOT NULL,
  "description" text,
  "source_kind" text NOT NULL DEFAULT 'UPLOAD',
  "subject_id" text,
  "class_id" text,
  "academic_year_id" text,
  "term_id" text,
  "file_asset_id" text,
  "raw_text" text,
  "char_count" integer,
  "word_count" integer,
  "page_count" integer,
  "extraction_state" text NOT NULL DEFAULT 'NONE',
  "extraction_error" text,
  "extracted_at" timestamptz,
  "ai_summary" text,
  "ai_meta" jsonb,
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "teaching_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "teaching_documents_school_status_idx"
  ON "teaching_documents" ("school_id", "status");
CREATE INDEX IF NOT EXISTS "teaching_documents_school_subject_idx"
  ON "teaching_documents" ("school_id", "subject_id");
CREATE INDEX IF NOT EXISTS "teaching_documents_school_class_idx"
  ON "teaching_documents" ("school_id", "class_id");

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_school_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_created_by_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_subject_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_subject_id_fkey"
    FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_class_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_academic_year_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_academic_year_id_fkey"
    FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_term_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_term_id_fkey"
    FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_documents" DROP CONSTRAINT IF EXISTS "teaching_documents_file_asset_id_fkey";
  ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_file_asset_id_fkey"
    FOREIGN KEY ("file_asset_id") REFERENCES "file_assets"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "teaching_documents_file_asset_id_key"
  ON "teaching_documents" ("file_asset_id") WHERE "file_asset_id" IS NOT NULL;

-- Document <-> topic links (a document may cover several topics/subtopics).
CREATE TABLE IF NOT EXISTS "teaching_document_topics" (
  "document_id" text NOT NULL,
  "topic_id" text NOT NULL,
  "school_id" text NOT NULL,
  CONSTRAINT "teaching_document_topics_pkey" PRIMARY KEY ("document_id", "topic_id")
);

CREATE INDEX IF NOT EXISTS "teaching_document_topics_school_topic_idx"
  ON "teaching_document_topics" ("school_id", "topic_id");

DO $$
BEGIN
  ALTER TABLE "teaching_document_topics" DROP CONSTRAINT IF EXISTS "teaching_document_topics_document_id_fkey";
  ALTER TABLE "teaching_document_topics" ADD CONSTRAINT "teaching_document_topics_document_id_fkey"
    FOREIGN KEY ("document_id") REFERENCES "teaching_documents"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_document_topics" DROP CONSTRAINT IF EXISTS "teaching_document_topics_topic_id_fkey";
  ALTER TABLE "teaching_document_topics" ADD CONSTRAINT "teaching_document_topics_topic_id_fkey"
    FOREIGN KEY ("topic_id") REFERENCES "teaching_topics"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_document_topics" DROP CONSTRAINT IF EXISTS "teaching_document_topics_school_id_fkey";
  ALTER TABLE "teaching_document_topics" ADD CONSTRAINT "teaching_document_topics_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Retrieval index chunks. The embedding column is intentionally provisioned
-- here (Stage 4 fills it) so indexing can rerun without another migration.
CREATE TABLE IF NOT EXISTS "teaching_document_chunks" (
  "id" text NOT NULL,
  "document_id" text NOT NULL,
  "school_id" text NOT NULL,
  "ordinal" integer NOT NULL,
  "heading" text,
  "content" text NOT NULL,
  "char_count" integer NOT NULL,
  "token_estimate" integer,
  "embedding" double precision[],
  "embedding_model" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "teaching_document_chunks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "teaching_document_chunks_document_ordinal_key"
  ON "teaching_document_chunks" ("document_id", "ordinal");

CREATE INDEX IF NOT EXISTS "teaching_document_chunks_school_document_idx"
  ON "teaching_document_chunks" ("school_id", "document_id");

DO $$
BEGIN
  ALTER TABLE "teaching_document_chunks" DROP CONSTRAINT IF EXISTS "teaching_document_chunks_document_id_fkey";
  ALTER TABLE "teaching_document_chunks" ADD CONSTRAINT "teaching_document_chunks_document_id_fkey"
    FOREIGN KEY ("document_id") REFERENCES "teaching_documents"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "teaching_document_chunks" DROP CONSTRAINT IF EXISTS "teaching_document_chunks_school_id_fkey";
  ALTER TABLE "teaching_document_chunks" ADD CONSTRAINT "teaching_document_chunks_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
