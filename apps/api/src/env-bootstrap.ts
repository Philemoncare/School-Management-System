import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads `.env` before any other module reads `process.env`.
 *
 * The API is a workspace package, so npm runs it with the working directory set
 * to `apps/api`. The deployment `.env` lives at the repository root, one level
 * above the workspace root, which plain `dotenv/config` never looks at. Search a
 * short list of known locations instead of relying on the caller's cwd, and stop
 * at the first file that exists so an explicit `apps/api/.env` still wins.
 */
const candidates = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '..', '.env'),
  resolve(process.cwd(), '..', '..', '.env'),
];

for (const path of candidates) {
  if (existsSync(path)) {
    config({ path, quiet: true });
    break;
  }
}
