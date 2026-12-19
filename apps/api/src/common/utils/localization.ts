export const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD-MM-YYYY'] as const;
export const TIME_FORMATS = ['12h', '24h'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export type TimeFormat = (typeof TIME_FORMATS)[number];

export interface RegionalSettings {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  firstDayOfWeek: 0 | 1;
  timezone: string;
  currency: string;
  locale: string;
  source: 'school' | 'auto';
}

const REGION_PRESETS: Record<string, { currency: string; dateFormat: DateFormat; timeFormat: TimeFormat; firstDayOfWeek: 0 | 1; locale: string }> = {
  'Africa/Accra': { currency: 'GHS', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-GH' },
  'Africa/Lagos': { currency: 'NGN', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-NG' },
  'Africa/Nairobi': { currency: 'KES', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-KE' },
  'Africa/Johannesburg': { currency: 'ZAR', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-ZA' },
  'Africa/Cairo': { currency: 'EGP', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-EG' },
  'Europe/London': { currency: 'GBP', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-GB' },
  'Europe/Paris': { currency: 'EUR', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'fr-FR' },
  'America/New_York': { currency: 'USD', dateFormat: 'MM/DD/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-US' },
  'America/Chicago': { currency: 'USD', dateFormat: 'MM/DD/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-US' },
  'America/Los_Angeles': { currency: 'USD', dateFormat: 'MM/DD/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-US' },
  'America/Toronto': { currency: 'CAD', dateFormat: 'YYYY-MM-DD', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-CA' },
  'Asia/Dubai': { currency: 'AED', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-AE' },
  'Asia/Kolkata': { currency: 'INR', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', firstDayOfWeek: 0, locale: 'en-IN' },
  'Asia/Singapore': { currency: 'SGD', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', firstDayOfWeek: 1, locale: 'en-SG' },
  'Australia/Sydney': { currency: 'AUD', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', firstDayOfWeek: 1, locale: 'en-AU' },
  UTC: { currency: 'USD', dateFormat: 'DD/MM/YYYY', timeFormat: '24h', firstDayOfWeek: 1, locale: 'en-GB' },
};

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function autoRegionalSettings(timezone = 'UTC', currency?: string): RegionalSettings {
  const tz = isValidTimezone(timezone) ? timezone : 'UTC';
  const preset = REGION_PRESETS[tz] || {
    currency: tz.startsWith('Africa/') ? 'GHS' : tz.startsWith('Europe/') ? 'EUR' : 'USD',
    dateFormat: (tz.startsWith('America/') ? 'MM/DD/YYYY' : 'DD/MM/YYYY') as DateFormat,
    timeFormat: '24h' as TimeFormat,
    firstDayOfWeek: 1 as const,
    locale: tz.startsWith('Africa/') ? 'en-GH' : 'en-GB',
  };
  return {
    ...preset,
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : preset.currency,
    timezone: tz,
    source: 'auto',
  };
}

function zoneParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: Number(map.hour),
    minute: map.minute,
    second: map.second,
  };
}

export function formatRegionalDate(date: Date, settings: Pick<RegionalSettings, 'dateFormat' | 'timezone'>): string {
  const p = zoneParts(date, isValidTimezone(settings.timezone) ? settings.timezone : 'UTC');
  switch (settings.dateFormat) {
    case 'MM/DD/YYYY':
      return `${p.month}/${p.day}/${p.year}`;
    case 'YYYY-MM-DD':
      return `${p.year}-${p.month}-${p.day}`;
    case 'DD-MM-YYYY':
      return `${p.day}-${p.month}-${p.year}`;
    default:
      return `${p.day}/${p.month}/${p.year}`;
  }
}

export function formatRegionalTime(date: Date, settings: Pick<RegionalSettings, 'timeFormat' | 'timezone'>): string {
  const p = zoneParts(date, isValidTimezone(settings.timezone) ? settings.timezone : 'UTC');
  if (settings.timeFormat === '12h') {
    const suffix = p.hour >= 12 ? 'PM' : 'AM';
    const hour12 = p.hour % 12 || 12;
    return `${hour12}:${p.minute} ${suffix}`;
  }
  return `${String(p.hour).padStart(2, '0')}:${p.minute}`;
}

/**
 * UTC instant corresponding to 00:00 of the calendar day containing `date` in
 * the given IANA timezone. Used for "today" counters so a school in Accra does
 * not see its day roll over at UTC midnight or at the server's local midnight.
 */
export function startOfDayInTimeZone(date: Date, timezone: string): Date {
  const tz = isValidTimezone(timezone) ? timezone : 'UTC';
  const dayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const byType: Record<string, string> = {};
  for (const part of dayParts) {
    if (part.type !== 'literal') byType[part.type] = part.value;
  }
  const year = Number(byType.year);
  const month = Number(byType.month);
  const day = Number(byType.day);
  const utcMidnight = Date.UTC(year, month - 1, day);

  // Find the offset the zone had at that instant and subtract it once. A
  // second pass settles DST transitions where the offset at UTC midnight
  // differs from the offset at local midnight.
  let candidate = utcMidnight;
  for (let pass = 0; pass < 2; pass += 1) {
    const p = zoneParts(new Date(candidate), tz);
    const localAtCandidate = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      p.hour,
      Number(p.minute),
      Number(p.second),
    );
    const desiredLocal = Date.UTC(year, month - 1, day);
    candidate += desiredLocal - localAtCandidate;
  }
  return new Date(candidate);
}

export function messageDateTimeVariables(
  settings: Pick<RegionalSettings, 'dateFormat' | 'timeFormat' | 'timezone'>,
  now = new Date(),
): Record<string, string> {
  const date = formatRegionalDate(now, settings);
  const time = formatRegionalTime(now, settings);
  return {
    date,
    time,
    currentDate: date,
    currentTime: time,
    current_date: date,
    current_time: time,
    datetime: `${date} ${time}`,
    currentDateTime: `${date} ${time}`,
    current_datetime: `${date} ${time}`,
  };
}
