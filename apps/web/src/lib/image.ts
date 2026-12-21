/**
 * Shared display helpers for profile images.
 *
 * Binary images are uploaded directly to Cloudflare R2 through
 * `uploadFileToStorage` in `@/lib/storage`; they are never stored as data URLs.
 */
export function initialsOf(first?: string | null, last?: string | null): string {
  const value = `${first || ''} ${last || ''}`.trim();
  if (!value) return '?';
  return value
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}
