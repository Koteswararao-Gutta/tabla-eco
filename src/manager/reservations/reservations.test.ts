import { describe, expect, it } from 'vitest';
import type { Reservation } from '@shared/data';
import { CHIME_BEFORE_MS, dueChimes, past, resFields, untilText, upcoming, validateRes } from './reservations';

const at = (s: string) => new Date(s).getTime();
const NOW = at('2026-12-18T18:00:00');
const r = (id: string, when: string, extra: Partial<Reservation> = {}) => ({
  id, name: id, phone: '480-555-0101', people: 4, dueAt: at(when), status: 'booked' as const, createdAt: 0, updatedAt: 0, ...extra,
});

describe('reservation lists', () => {
  const list = [
    r('later', '2026-12-25T19:00:00'),
    r('tonight', '2026-12-18T19:30:00'),
    r('lunch', '2026-12-18T12:00:00', { status: 'arrived' }),
    r('tomorrow', '2026-12-19T18:00:00'),
    r('gone', '2026-12-18T20:00:00', { status: 'cancelled' }),
    r('yesterday', '2026-12-17T19:00:00'),
  ];
  it('groups what is coming by day, keeps today\'s arrived ones, leaves out cancelled and earlier days', () => {
    const g = upcoming(list, NOW);
    expect(g.today.map((x) => x.id)).toEqual(['lunch', 'tonight']);
    expect(g.tomorrow.map((x) => x.id)).toEqual(['tomorrow']);
    expect(g.later.map((x) => x.id)).toEqual(['later']);
  });
  it('past: earlier days and cancelled, newest first', () => {
    expect(past(list, NOW).map((x) => x.id)).toEqual(['gone', 'yesterday']);
  });
});

describe('the front chime', () => {
  it('starts 30 minutes before and stops 15 minutes late', () => {
    const x = r('a', '2026-12-18T19:00:00');
    expect(dueChimes([x], x.dueAt - CHIME_BEFORE_MS - 60_000)).toEqual([]);
    expect(dueChimes([x], x.dueAt - CHIME_BEFORE_MS)).toHaveLength(1);
    expect(dueChimes([x], x.dueAt + 15 * 60_000)).toHaveLength(1);
    expect(dueChimes([x], x.dueAt + 16 * 60_000)).toEqual([]);
  });
  it('stays quiet once someone tapped Got it, unless the time changes; never for arrived or cancelled', () => {
    const t = at('2026-12-18T19:00:00') - 10 * 60_000;
    expect(dueChimes([r('a', '2026-12-18T19:00:00', { frontAckFor: at('2026-12-18T19:00:00') })], t)).toEqual([]);
    expect(dueChimes([r('a', '2026-12-18T19:00:00', { frontAckFor: at('2026-12-18T18:30:00') })], t)).toHaveLength(1);
    expect(dueChimes([r('a', '2026-12-18T19:00:00', { status: 'arrived' }), r('b', '2026-12-18T19:00:00', { status: 'cancelled' })], t)).toEqual([]);
  });
  it('says how long until they come', () => {
    expect(untilText(NOW + 25 * 60_000, NOW)).toBe('in 25 min');
    expect(untilText(NOW, NOW)).toBe('now');
    expect(untilText(NOW - 10 * 60_000, NOW)).toBe('10 min late');
  });
});

describe('the form', () => {
  const ok = { name: ' Sharma ', phone: '(480) 555-0101', people: '6', date: '2026-12-18', time: '19:30' };
  it('saves name, phone, people, date and time', () => {
    expect(validateRes(ok)).toEqual({});
    expect(resFields(ok)).toEqual({ name: 'Sharma', phone: '(480) 555-0101', people: 6, dueAt: at('2026-12-18T19:30:00') });
  });
  it('asks for every field', () => {
    const e = validateRes({ name: '', phone: '', people: '', date: '2026-12-18', time: '' });
    expect(Object.keys(e).sort()).toEqual(['name', 'people', 'phone', 'time']);
    expect(validateRes({ ...ok, people: '0' }).people).toBeTruthy();
    expect(validateRes({ ...ok, phone: '555' }).phone).toBeTruthy();
  });
});
