/**
 * Time helpers shared by manual attendance and fingerprint devices.
 *
 * Devices push wall-clock timestamps without an offset (for example
 * "2026-12-15 07:42:10"), so they must be interpreted in the school's own
 * timezone before they can be compared with a session date or the school's
 * start time.
 */

const DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/;
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HAS_OFFSET_PATTERN = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function safeTimeZone(timeZone?: string | null): string {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return 'UTC';
  }
}

function wallClockInTimeZone(date: Date, timeZone?: string | null): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

function timeZoneOffsetMs(date: Date, timeZone?: string | null): number {
  const clock = wallClockInTimeZone(date, timeZone);
  const asUtc = Date.UTC(
    clock.year,
    clock.month - 1,
    clock.day,
    clock.hour,
    clock.minute,
    clock.second,
  );
  return asUtc - date.getTime();
}

/** Converts a wall-clock time in `timeZone` to the matching UTC instant. */
function wallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
  timeZone?: string | null,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  let guess = wall;
  // Two passes handle ordinary DST transitions; a third is harmless and keeps
  // zones with unusual offsets stable.
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = timeZoneOffsetMs(new Date(guess), timeZone);
    guess = wall - offset;
  }
  return new Date(guess);
}

/**
 * Parses a timestamp from a device or API payload. Values without an offset
 * are treated as school-local wall time, which is what ZKTeco sends.
 */
export function parseDeviceTimestamp(
  value: string | number | Date,
  timeZone?: string | null,
): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error('Invalid punch timestamp');
    return value;
  }

  if (typeof value === 'number') {
    // ZKTeco firmware sometimes reports epoch seconds rather than milliseconds.
    const millis = value < 10_000_000_000 ? value * 1000 : value;
    const parsed = new Date(millis);
    if (Number.isNaN(parsed.getTime())) throw new Error('Invalid punch timestamp');
    return parsed;
  }

  const text = String(value ?? '').trim();
  if (!text) throw new Error('Punch timestamp is required');

  const dateTime = text.match(DATE_TIME_PATTERN);
  if (dateTime) {
    const [, year, month, day, hour, minute, second, millis] = dateTime;
    return wallClockToUtc(
      Number(year),
      Number(month),
      Number(day),
      Number(hour),
      Number(minute),
      Number(second ?? 0),
      Number((millis ?? '0').padEnd(3, '0')),
      timeZone,
    );
  }

  const dateOnly = text.match(DATE_ONLY_PATTERN);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    return wallClockToUtc(Number(year), Number(month), Number(day), 0, 0, 0, 0, timeZone);
  }

  if (HAS_OFFSET_PATTERN.test(text)) {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const fallback = new Date(text);
  if (!Number.isNaN(fallback.getTime())) return fallback;
  throw new Error(`Invalid punch timestamp: ${text}`);
}

/** School-local calendar key, e.g. "2026-12-15". */
export function schoolDateKey(value: Date, timeZone?: string | null): string {
  const clock = wallClockInTimeZone(value, timeZone);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${clock.year}-${pad(clock.month)}-${pad(clock.day)}`;
}

/** The `@db.Date` value for the school-local day containing `value`. */
export function schoolDateOnly(value: Date, timeZone?: string | null): Date {
  return new Date(`${schoolDateKey(value, timeZone)}T00:00:00.000Z`);
}

export function parseDateKey(value: string | Date, timeZone?: string | null): Date {
  if (value instanceof Date) return schoolDateOnly(value, timeZone);
  const key = String(value ?? '').trim();
  if (!DATE_ONLY_PATTERN.test(key)) {
    return schoolDateOnly(parseDeviceTimestamp(key, timeZone), timeZone);
  }
  return new Date(`${key}T00:00:00.000Z`);
}

export function minutesSinceMidnight(value: Date, timeZone?: string | null): number {
  const clock = wallClockInTimeZone(value, timeZone);
  return clock.hour * 60 + clock.minute;
}

/** UTC instants bounding the school-local day that contains `value`. */
export function schoolDayRange(value: Date, timeZone?: string | null) {
  const key = schoolDateKey(value, timeZone);
  const start = parseDeviceTimestamp(`${key} 00:00:00`, timeZone);
  return {
    key,
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}

function parseClock(value?: string | null): number | null {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export interface LatenessResult {
  late: boolean;
  minutesLate: number;
  startMinutes: number;
  graceMinutes: number;
}

/**
 * Applies the school's attendance start time and grace window to a punch.
 * A device can override the grace window for its own site.
 */
export function calculateLateness(
  punchedAt: Date,
  options: {
    timeZone?: string | null;
    startTime?: string | null;
    graceMinutes?: number | null;
    deviceGraceMinutes?: number | null;
  },
): LatenessResult {
  const startMinutes = parseClock(options.startTime) ?? 7 * 60 + 30;
  const graceMinutes = Math.max(
    0,
    Number(options.deviceGraceMinutes ?? options.graceMinutes ?? 15) || 0,
  );
  const arrived = minutesSinceMidnight(punchedAt, options.timeZone);
  const minutesLate = Math.max(0, arrived - startMinutes);
  return {
    late: arrived > startMinutes + graceMinutes,
    minutesLate,
    startMinutes,
    graceMinutes,
  };
}
