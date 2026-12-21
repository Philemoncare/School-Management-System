-- Mandatory R2 object storage: metadata tables and asset references.
-- Binary content is never stored in PostgreSQL; these tables only hold
-- ownership, keys, checksums, dimensions, and lifecycle state.

CREATE TYPE "FileAssetStatus" AS ENUM ('PENDING_UPLOAD', 'PROCESSING', 'READY', 'FAILED', 'RETIRING', 'DELETED');
CREATE TYPE "FileAssetVisibility" AS ENUM ('PRIVATE', 'PUBLIC');
CREATE TYPE "FileAssetVariantKind" AS ENUM ('ORIGINAL', 'DISPLAY', 'THUMBNAIL');

CREATE TABLE "file_assets" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "uploaded_by_id" TEXT,
    "owner_user_id" TEXT,
    "purpose" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "status" "FileAssetStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "visibility" "FileAssetVisibility" NOT NULL DEFAULT 'PRIVATE',
    "metadata" JSONB,
    "expires_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "file_assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "file_asset_variants" (
    "id" TEXT NOT NULL,
    "file_asset_id" TEXT NOT NULL,
    "variant" "FileAssetVariantKind" NOT NULL,
    "provider" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "checksum_sha256" TEXT,
    "cache_control" TEXT NOT NULL,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_asset_variants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "file_assets_storage_key_key" ON "file_assets"("storage_key");
CREATE INDEX "file_assets_school_id_purpose_idx" ON "file_assets"("school_id", "purpose");
CREATE INDEX "file_assets_school_id_created_at_idx" ON "file_assets"("school_id", "created_at");
CREATE INDEX "file_assets_status_expires_at_idx" ON "file_assets"("status", "expires_at");
CREATE UNIQUE INDEX "file_asset_variants_storage_key_key" ON "file_asset_variants"("storage_key");
CREATE INDEX "file_asset_variants_file_asset_id_idx" ON "file_asset_variants"("file_asset_id");

ALTER TABLE "file_assets" ADD CONSTRAINT "file_assets_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "file_assets" ADD CONSTRAINT "file_assets_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "file_assets" ADD CONSTRAINT "file_assets_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "file_asset_variants" ADD CONSTRAINT "file_asset_variants_file_asset_id_fkey" FOREIGN KEY ("file_asset_id") REFERENCES "file_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nullable legacy-compatible asset references. Existing URL columns are kept
-- during migration and only cleared after verification succeeds.
ALTER TABLE "schools" ADD COLUMN "logo_asset_id" TEXT;
ALTER TABLE "schools" ADD COLUMN "signature_asset_id" TEXT;
ALTER TABLE "schools" ADD COLUMN "stamp_asset_id" TEXT;
ALTER TABLE "schools" ADD COLUMN "background_asset_id" TEXT;
ALTER TABLE "students" ADD COLUMN "photo_asset_id" TEXT;
ALTER TABLE "teachers" ADD COLUMN "photo_asset_id" TEXT;
ALTER TABLE "staff" ADD COLUMN "photo_asset_id" TEXT;
ALTER TABLE "message_attachments" ADD COLUMN "file_asset_id" TEXT;
ALTER TABLE "books" ADD COLUMN "cover_asset_id" TEXT;
ALTER TABLE "vehicle_documents" ADD COLUMN "file_asset_id" TEXT;
ALTER TABLE "driver_documents" ADD COLUMN "file_asset_id" TEXT;
ALTER TABLE "teacher_tasks" ADD COLUMN "attachment_asset_id" TEXT;
ALTER TABLE "staff_documents" ADD COLUMN "file_asset_id" TEXT;
ALTER TABLE "admission_application_documents" ADD COLUMN "file_asset_id" TEXT;
ALTER TABLE "health_documents" ADD COLUMN "file_asset_id" TEXT;
