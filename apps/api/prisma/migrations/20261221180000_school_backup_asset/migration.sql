-- Move school backup artifacts into the central object storage module.
-- The archive itself lives in R2 (or the configured provider); this table
-- keeps only the asset reference alongside the legacy on-disk filename so
-- existing backups stay downloadable until they are migrated or pruned.
ALTER TABLE "school_backups" ADD COLUMN IF NOT EXISTS "file_asset_id" TEXT;

CREATE INDEX IF NOT EXISTS "school_backups_file_asset_id_idx"
    ON "school_backups" ("file_asset_id");
