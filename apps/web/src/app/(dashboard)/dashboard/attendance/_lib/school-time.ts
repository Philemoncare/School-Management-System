/**
 * School-time helpers for the attendance screens.
 *
 * Attendance is a school-local concept: a register belongs to a calendar day in
 * the school's timezone, and clock-in / session times are wall-clock values in
 * that same timezone. The browser may be in a different timezone, so every
 * attendance page converts through the school timezone returned by
 * `GET /attendance/settings` instead of using the browser's local clock.
 */

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function safeTimeZone(timeZone?: string | null): string {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/** `yyyy-mm-dd` for the school-local day that contains `value`. */
export function schoolDateKey(value: Date | string, timeZone?: string | null): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** `yyyy-mm-dd` for today in the school timezone. */
export function schoolToday(timeZone?: string | null): string {
  return schoolDateKey(new Date(), timeZone);
}

function offsetMinutesFor(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/**
 * Converts a school-local wall clock (`yyyy-mm-dd` + `HH:MM`) into the matching
 * UTC instant, so the API receives an unambiguous timestamp.
 */
export function wallClockToIso(
  dateKey: string,
  time: string,
  timeZone?: string | null,
): string | null {
  const dateMatch = DATE_KEY_PATTERN.exec(dateKey.trim());
  const timeMatch = TIME_PATTERN.exec(time.trim());
  if (!dateMatch || !timeMatch) return null;

  const [, year, month, day] = dateMatch;
  const [, hour, minute] = timeMatch;
  const zone = safeTimeZone(timeZone);

  const naive = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  // Two passes settle the offset for zones that observe daylight saving.
  let instant = naive - offsetMinutesFor(new Date(naive), zone) * 60000;
  instant = naive - offsetMinutesFor(new Date(instant), zone) * 60000;
  return new Date(instant).toISOString();
}

/** `HH:MM` for an instant, rendered in the school timezone. */
export function schoolTimeValue(value: string | Date | null | undefined, timeZone?: string | null): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimeZone(timeZone),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}`;
}

/** Short date label for a `@db.Date` value, which the API sends as UTC midnight. */
export function formatDateOnly(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
