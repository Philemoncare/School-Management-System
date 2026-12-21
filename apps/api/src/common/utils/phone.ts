/**
 * Phone numbers are stored in one canonical shape so that uniqueness checks and
 * SMS delivery agree. Ghanaian numbers are collapsed to E.164 (+233...) no
 * matter how they were entered, and other international numbers keep a leading
 * "+" when supplied.
 *
 *   "053 698 4752"     -> "+233536984752"
 *   "233536984752"     -> "+233536984752"
 *   "+233 59 981 1870" -> "+233599811870"
 *   "+44 7700 900123"  -> "+447700900123"
 *   "" / null          -> null
 *
 * The database enforces uniqueness on the stored value, so every write must go
 * through `normalizePhone` first.
 */
export function normalizePhone(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('233') && digits.length === 12) {
    return `+${digits}`;
  }
  if (!raw.startsWith('+') && /^0\d{9}$/.test(digits)) {
    return `+233${digits.slice(1)}`;
  }
  return `${raw.startsWith('+') ? '+' : ''}${digits}`;
}

/** A usable contact number: 7-15 digits after normalisation. */
export function isValidPhone(value?: string | null): boolean {
  const normalized = normalizePhone(value);
  if (!normalized) return false;
  const digits = normalized.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}
