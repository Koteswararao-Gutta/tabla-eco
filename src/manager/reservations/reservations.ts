// Pure helpers for table reservations (front and manager apps). No React, no store: everything takes `now`.
import type { Reservation } from '@shared/data';
import { dayStart, fromInputs, toDateInput, toTimeInput } from '../catering/orders';

type R = Reservation & { id?: string };

const MIN = 60_000;

/** The front app chimes this long before a reservation. */
export const CHIME_BEFORE_MS = 30 * MIN;
/** Once the guests are this late, the reminder goes away by itself. */
export const CHIME_LATE_MS = 15 * MIN;
/** While a reminder waits, the soft chime plays again this often until someone taps "Got it". */
export const CHIME_EVERY_MS = 3 * MIN;

export const NAME_MAX = 200;
export const PHONE_MAX = 40;
export const PEOPLE_MAX = 500;

/** Reservations still to come by day (today's arrived ones stay in Today, ticked), soonest first. */
export function upcoming<T extends R>(list: T[], now: number): { today: T[]; tomorrow: T[]; later: T[] } {
  const today = dayStart(now);
  const tomorrow = dayStart(now, 1);
  const after = dayStart(now, 2);
  const g = { today: [] as T[], tomorrow: [] as T[], later: [] as T[] };
  for (const r of [...list].sort((a, b) => a.dueAt - b.dueAt)) {
    if (r.status === 'cancelled' || r.dueAt < today) continue;
    if (r.dueAt < tomorrow) g.today.push(r);
    else if (r.status !== 'booked') continue;
    else if (r.dueAt < after) g.tomorrow.push(r);
    else g.later.push(r);
  }
  return g;
}

/** Earlier days and cancelled ones, newest first. */
export function past<T extends R>(list: T[], now: number): T[] {
  const today = dayStart(now);
  return list.filter((r) => r.status === 'cancelled' || r.dueAt < today).sort((a, b) => b.dueAt - a.dueAt);
}

/** Reservations the front app should chime for now: booked, within 30 minutes (or up to 15 minutes late),
 *  and nobody tapped "Got it" for this time yet. Soonest first. */
export function dueChimes<T extends R>(list: readonly T[], now: number): T[] {
  return list
    .filter((r) => r.status === 'booked' && r.frontAckFor !== r.dueAt && now >= r.dueAt - CHIME_BEFORE_MS && now <= r.dueAt + CHIME_LATE_MS)
    .sort((a, b) => a.dueAt - b.dueAt);
}

/** "in 25 min", "now" or "10 min late". */
export function untilText(dueAt: number, now: number): string {
  const m = Math.round((dueAt - now) / MIN);
  if (m > 0) return `in ${m} min`;
  if (m === 0) return 'now';
  return `${-m} min late`;
}

export const peopleText = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

// ---------- the form ----------

export interface ResForm {
  name: string;
  phone: string;
  people: string;
  date: string;
  time: string;
}
export type ResErrors = Partial<Record<keyof ResForm, string>>;

/** A new reservation starts today with no time, so nobody saves a wrong time by mistake. */
export const emptyResForm = (now: number): ResForm => ({ name: '', phone: '', people: '', date: toDateInput(now), time: '' });

export const formFrom = (r: Reservation): ResForm => ({ name: r.name, phone: r.phone, people: String(r.people), date: toDateInput(r.dueAt), time: toTimeInput(r.dueAt) });

export function validateRes(f: ResForm): ResErrors {
  const e: ResErrors = {};
  if (!f.name.trim()) e.name = 'Enter a name.';
  else if (f.name.trim().length > NAME_MAX) e.name = `Keep the name under ${NAME_MAX} letters.`;
  const digits = f.phone.replace(/\D/g, '');
  if (!digits) e.phone = 'Enter a phone number.';
  else if (digits.length < 7 || f.phone.trim().length > PHONE_MAX) e.phone = 'Check the phone number.';
  const n = Number(f.people.trim());
  if (!f.people.trim()) e.people = 'How many people?';
  else if (!Number.isInteger(n) || n < 1 || n > PEOPLE_MAX) e.people = 'Enter a whole number, 1 or more.';
  if (!f.date) e.date = 'Pick a date.';
  if (!f.time) e.time = 'Pick a time.';
  else if (f.date && fromInputs(f.date, f.time) === null) e.time = 'Check the date and time.';
  return e;
}

/** The fields to save from a valid form. */
export function resFields(f: ResForm): Pick<Reservation, 'name' | 'phone' | 'people' | 'dueAt'> {
  return { name: f.name.trim(), phone: f.phone.trim(), people: Number(f.people.trim()), dueAt: fromInputs(f.date, f.time)! };
}
