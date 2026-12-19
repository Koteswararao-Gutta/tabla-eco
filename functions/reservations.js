// 30-minute reservation alerts for the front app's phones and tablets (works with the app closed).
// Kept free of Firebase so it can be tested on its own.
import { MAX_AHEAD_MS, MAX_BODY, MAX_NAME, MAX_TITLE, TIME_ZONE } from './reminders.js';

export const RES_REMIND_MS = 30 * 60_000;
export const RES_LINK = 'https://koteswararao-gutta.github.io/tabla-eco/front/#/front/reservations';

/** Still coming: booked (not arrived or cancelled). */
export const isBooked = (r) => !!r && r.status === 'booked' && typeof r.dueAt === 'number';

/** When to wake up for this reservation, or null. The id makes re-saves at the same time not ring twice. */
export function planResReminder(id, r, now) {
  if (!isBooked(r) || r.dueAt <= now) return null;
  const at = Math.min(Math.max(now, r.dueAt - RES_REMIND_MS), now + MAX_AHEAD_MS);
  return { at, dueAt: r.dueAt, id: `res-${id}-${r.dueAt}-${Math.round(at / 60_000)}`.replace(/[^A-Za-z0-9_-]/g, '_') };
}

/** Set (again) only when it becomes booked or its time moves. */
export function shouldScheduleRes(before, after) {
  if (!isBooked(after)) return false;
  return !(isBooked(before) && before.dueAt === after.dueAt);
}

/** 'send', 'later' (still more than 30 min away) or 'skip' (arrived, cancelled, moved, already sent, past). */
export function onResRing(r, task, now) {
  if (!isBooked(r) || r.dueAt !== task.dueAt) return 'skip';
  if (r.remindedFor === task.dueAt || r.dueAt <= now) return 'skip';
  // Already seen for this time: "Got it" in the front app, or booked less than 30 minutes ahead (the app marks it).
  if (r.frontAckFor === task.dueAt) return 'skip';
  if (r.dueAt - now > RES_REMIND_MS + 5 * 60_000) return 'later';
  return 'send';
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** "Reservation in 30 min" / "Sharma, 6 people at 7:30 PM". */
export function resAlertFor(r, now) {
  const mins = Math.max(1, Math.round((r.dueAt - now) / 60_000));
  const time = new Date(r.dueAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });
  const name = cut(String(r.name || '').trim(), MAX_NAME) || 'Reservation';
  const people = Number(r.people) || 0;
  return {
    title: cut(`Reservation in ${mins} min`, MAX_TITLE),
    body: cut(`${name}, ${people} ${people === 1 ? 'person' : 'people'} at ${time}`, MAX_BODY),
    link: RES_LINK,
  };
}
