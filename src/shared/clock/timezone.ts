// The restaurant runs on Arizona time (America/Phoenix: UTC-7 all year, no daylight saving).
// Every date and time in the app is typed and shown in Arizona time, whatever the device is set to, so
// someone answering the phone in another country enters orders exactly like someone at the counter.
// Never use a Date's local getters (getHours, setHours, new Date(y, m, d), toLocale… without a zone): use these.

export const RESTAURANT_ZONE = 'America/Phoenix';
const AZ_BEHIND_UTC = 7 * 3_600_000;

/** `ms` as an Arizona calendar date and clock time: read it with the UTC getters only (getUTCHours, …). */
export const azParts = (ms: number): Date => new Date(ms - AZ_BEHIND_UTC);

/** The moment (ms) of an Arizona date and time. `month` is 0-11; out-of-range values roll over, like `new Date(y, m, d)`. */
export const azTime = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  Date.UTC(year, month, day, hour, minute) + AZ_BEHIND_UTC;

/** An Arizona date in words, such as { weekday: 'short', month: 'short', day: 'numeric' }: "Fri, Nov 20". */
export const azDateText = (ms: number, options: Intl.DateTimeFormatOptions): string =>
  azParts(ms).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** "5:30 PM" in Arizona. */
export const azTimeText = (ms: number): string =>
  azParts(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

/** The Arizona date as "yyyy-mm-dd". */
export function azIsoDate(ms: number): string {
  const d = azParts(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** Minutes ahead of UTC that `zone` is at time `at` (Phoenix: -420). `null` if the zone is unknown. */
export function zoneOffsetMinutes(zone: string, at: number): number | null {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(at);
  } catch {
    return null;
  }
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  if (!Number.isFinite(wall)) return null;
  return Math.round((wall - Math.floor(at / 1000) * 1000) / 60_000);
}

/** True when a device in `zone` shows a different clock time than Arizona at time `at`.
 *  `fallbackOffset` (minutes ahead of UTC) is used when the zone name is missing or unknown. */
export function zoneDiffersFromArizona(zone: string | undefined, at: number, fallbackOffset: number): boolean {
  const arizona = zoneOffsetMinutes(RESTAURANT_ZONE, at) ?? -420;
  const device = (zone ? zoneOffsetMinutes(zone, at) : null) ?? fallbackOffset;
  return device !== arizona;
}

/** Checks this device right now. */
export function deviceZoneIsWrong(at = Date.now()): boolean {
  let zone: string | undefined;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    zone = undefined;
  }
  return zoneDiffersFromArizona(zone, at, -new Date(at).getTimezoneOffset());
}
