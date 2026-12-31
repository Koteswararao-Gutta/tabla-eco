// Someone in India answers the restaurant's phone and enters orders: with the phone on India time, everything
// they type and see must still be Arizona time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dateText, dayLabel, dayStart, fromInputs, monthGrid, shareText, timeLabel, toDateInput, toTimeInput } from '../../manager/catering/orders';
import { estimateText } from '../../manager/catering/estimates';
import { olderStep } from '../../manager/catering/data';
import { periodOf, weekStart } from '../../manager/more/analytics';
import { rangeFor } from '../../manager/more/export';
import { formatWhen, fromLocalInput, toLocalInput } from '../../manager/screens/logic';
import { resFields } from '../../manager/reservations/reservations';
import { staffedAt, staffedSpans } from '../../kitchen/reminder';
import { kitchenGroups } from '../../kitchen/days';

const at = (iso: string) => Date.parse(iso + '-07:00');
const DUE = at('2027-01-02T17:00:00'); // Saturday 5 PM in Arizona, Sunday 5:30 AM in India
const NOW = at('2027-01-02T12:00:00');

let before: string | undefined;
beforeAll(() => {
  before = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata';
});
afterAll(() => {
  process.env.TZ = before;
});

describe('a phone on India time', () => {
  it('really is on India time here', () => {
    expect(new Date(DUE).getHours()).toBe(5);
    expect(new Date(DUE).getDate()).toBe(3);
  });

  it('saves the typed date and time as Arizona time', () => {
    expect(fromInputs('2027-01-02', '17:00')).toBe(DUE);
    expect(toDateInput(DUE)).toBe('2027-01-02');
    expect(toTimeInput(DUE)).toBe('17:00');
    expect(resFields({ name: 'A', phone: '6025550101', people: '4', date: '2027-01-02', time: '17:00' }).dueAt).toBe(DUE);
  });

  it('shows Arizona dates and times', () => {
    expect(timeLabel(DUE)).toBe('5:00 PM');
    expect(dateText(DUE)).toBe('Sat, Jan 2');
    expect(dayLabel(DUE, NOW)).toBe('Today');
    // 11 PM Friday in Arizona is already Saturday in India: Saturday's order is still "Tomorrow".
    expect(dayLabel(DUE, at('2027-01-01T23:00:00'))).toBe('Tomorrow');
    expect(dayStart(DUE)).toBe(at('2027-01-02T00:00:00'));
    expect(kitchenGroups([{ status: 'open', dueAt: DUE } as never], NOW)[0].kind).toBe('today');
  });

  it('WhatsApp texts say Arizona time', () => {
    const o = { customerName: 'A', phone: '', dueAt: DUE, type: 'pickup', items: 'Samosa', notes: '', status: 'open' };
    expect(shareText(o as never)).toContain('Sat, Jan 2, 5:00 PM');
    expect(estimateText({ ...o, lines: [], total: 0 } as never, 'Tabla', NOW)).toContain('Sat, Jan 2, 5:00 PM');
  });

  it('calendar, analytics, export and screens use Arizona days', () => {
    const jan = monthGrid(2027, 0);
    expect(jan[0]).toEqual([null, null, null, null, null, at('2027-01-01T00:00:00'), at('2027-01-02T00:00:00')]);
    expect(jan.flat().filter((d) => d !== null)).toHaveLength(31);
    expect(weekStart(DUE)).toBe(at('2026-12-28T00:00:00'));
    expect(periodOf('month', DUE)).toEqual({ from: at('2027-01-01T00:00:00'), to: at('2027-02-01T00:00:00') });
    expect(rangeFor('lastMonth', DUE)).toEqual({ from: at('2026-12-01T00:00:00'), to: at('2027-01-01T00:00:00') });
    expect(olderStep(at('2027-01-02T00:00:00'))).toBe(at('2026-07-02T00:00:00'));
    expect(fromLocalInput('2027-01-02T17:00')).toBe(DUE);
    expect(toLocalInput(DUE)).toBe('2027-01-02T17:00');
    expect(formatWhen(DUE, NOW)).toBe('Sat 5 PM');
  });

  it('kitchen hours are Arizona hours', () => {
    const spans = staffedSpans(null, dayStart(NOW))!;
    expect(spans.length).toBeGreaterThan(0);
    expect(toDateInput(spans[0][0])).toBe('2027-01-02');
    expect(staffedAt(at('2027-01-02T18:00:00'), null)).toBe(true);
    expect(staffedAt(at('2027-01-02T03:00:00'), null)).toBe(false);
  });
});
