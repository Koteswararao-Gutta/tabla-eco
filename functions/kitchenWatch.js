// Kitchen-silent alert: the kitchen tablet is the restaurant's only alarm for catering orders. It reports in every
// 2 minutes (heartbeats/kitchen). When it goes quiet while people are in the kitchen (the staff schedule's hours,
// minus the break), the phones get one alert, and one more when it is back.
// Kept free of Firebase so it can be tested on its own.
import { TIME_ZONE } from './reminders.js';

/** Quiet this long (about 7 missed heartbeats) counts as silent. */
export const SILENT_MS = 15 * 60_000;
/** After opening (or the break) the tablet gets this long to come on before it counts. */
export const GRACE_MIN = 10;
export const KITCHEN_LINK = 'https://koteswararao-gutta.github.io/tabla-eco/#/manager/catering';

/** The shift planner's starting hours (src/manager/staff/model.ts defaults), used until the manager saves the
 *  schedule once. Minutes after midnight; days start on Monday. */
const WEEKDAY = { open: 660, close: 1260, brk: [840, 1020] };
const WEEKEND = { open: 660, close: 1320, brk: null };
export const DEFAULT_STAFF = { settings: { prepStart: 600, days: [WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, WEEKEND, WEEKEND, WEEKEND] }, special: {} };

const num = (x) => typeof x === 'number' && Number.isFinite(x);

/** The restaurant's day, weekday (0 = Monday) and minute of the day for a time. */
export function restaurantClock(ms) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  return { day: `${parts.year}-${parts.month}-${parts.day}`, weekday, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/**
 * Staffed times on a day as [from, to] minutes: prep start (the same lead before opening as a normal day) to
 * closing, without the break. Same rules as the kitchen tablet's alarm (src/kitchen/reminder.ts staffedSpans).
 * [] when closed; null when the schedule can't be read. `staff` null = not saved yet: the planner's starting hours.
 */
export function staffedMinutes(staff, day, weekday) {
  const c = staff ?? DEFAULT_STAFF;
  const s = c?.settings;
  if (!s || !Array.isArray(s.days) || s.days.length !== 7) return null;
  const special = c.special && typeof c.special === 'object' ? c.special[day] : undefined;
  const base = s.days[weekday];
  const h = special ?? base;
  if (!h || h.closed) return [];
  if (!num(h.open) || !num(h.close) || h.close <= h.open) return null;
  const lead = num(s.prepStart) && base && num(base.open) ? Math.max(0, base.open - s.prepStart) : 0;
  const start = h.open - lead;
  const brk = Array.isArray(h.brk) && num(h.brk[0]) && num(h.brk[1]) && h.brk[0] > h.open && h.brk[1] > h.brk[0] && h.brk[1] < h.close ? h.brk : null;
  return brk ? [[start, brk[0]], [brk[1], h.close]] : [[start, h.close]];
}

/** True when people have been in the kitchen for at least GRACE_MIN (so the tablet had time to come on).
 *  An unreadable schedule never alerts (better quiet than waking the manager at 3 AM). */
export function watching(now, staff) {
  const { day, weekday, minute } = restaurantClock(now);
  const spans = staffedMinutes(staff, day, weekday);
  if (!spans) return false;
  return spans.some(([a, b]) => minute >= a + GRACE_MIN && minute < b);
}

/** "2:35 PM" in restaurant time. */
const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });

/**
 * What to do on each check. `lastSeen` is the tablet's last heartbeat (undefined if it never reported);
 * `state` is what was last sent ({ silentSince, day } after a silent alert, or null).
 * Returns { alert, state }: an alert to send (or null) and the state to save (undefined = leave it).
 * One silent alert per silence per day (still silent the next day: one more), and one "back" alert after it.
 */
export function kitchenCheck({ lastSeen, state, staff, now }) {
  if (!num(lastSeen)) return { alert: null, state: undefined }; // never reported: nothing to compare with
  const quiet = now - lastSeen >= SILENT_MS;
  const alerted = state && num(state.silentSince) ? state : null;
  if (!quiet) {
    if (!alerted) return { alert: null, state: undefined };
    return {
      alert: { title: 'Kitchen tablet is back', body: `The kitchen tablet is working again (since ${clock(lastSeen)}).`, link: KITCHEN_LINK },
      state: null,
    };
  }
  if (!watching(now, staff)) return { alert: null, state: undefined };
  const { day } = restaurantClock(now);
  if (alerted && alerted.silentSince === lastSeen && alerted.day === day) return { alert: null, state: undefined };
  const since = restaurantClock(lastSeen).day === day ? `since ${clock(lastSeen)}` : 'since an earlier day';
  return {
    alert: {
      title: 'Kitchen tablet is not working',
      body: `No word from the kitchen tablet ${since}. Catering alarms won't ring. Check it is on, plugged in, on Wi-Fi and showing the Tabla app.`,
      link: KITCHEN_LINK,
    },
    state: { silentSince: lastSeen, day, at: now },
  };
}
