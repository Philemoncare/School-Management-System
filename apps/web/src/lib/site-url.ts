const FALLBACK_SITE_URL = "http://localhost:3000";

/**
 * Canonical public origin for metadata, robots.txt and sitemap.xml.
 * Uses the same APP_URL / FRONTEND_URL settings as the API link generation.
 */
export function getSiteUrl(): string {
  const candidate =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.FRONTEND_URL ||
    FALLBACK_SITE_URL;

  try {
    return new URL(candidate).origin;
  } catch {
    return FALLBACK_SITE_URL;
  }
}
