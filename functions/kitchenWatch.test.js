import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_STAFF, kitchenCheck, restaurantClock, SILENT_MS, staffedMinutes, watching } from './kitchenWatch.js';

const MIN = 60_000;
// Wed Dec 2 2026 and Sat Dec 5 2026, h:mm in Phoenix (UTC-7, no daylight saving).
const wed = (h, m = 0) => Date.UTC(2026, 11, 2, 7 + h, m);
const sat = (h, m = 0) => Date.UTC(2026, 11, 5, 7 + h, m);

test('restaurantClock uses Phoenix time', () => {
  assert.deepEqual(restaurantClock(wed(14, 5)), { day: '2026-12-02', weekday: 2, minute: 14 * 60 + 5 });
  assert.deepEqual(restaurantClock(wed(23, 59)), { day: '2026-12-02', weekday: 2, minute: 23 * 60 + 59 });
  assert.equal(restaurantClock(wed(24)).day, '2026-12-03');
  assert.equal(restaurantClock(sat(12)).weekday, 5);
});

test('staffedMinutes: prep start to close, without the 2 to 5 PM break', () => {
  assert.deepEqual(staffedMinutes(null, '2026-12-02', 2), [[600, 840], [1020, 1260]]);
  assert.deepEqual(staffedMinutes(null, '2026-12-05', 5), [[600, 1320]]);
  const closedMonday = { ...DEFAULT_STAFF, settings: { ...DEFAULT_STAFF.settings, days: [{ closed: true }, ...DEFAULT_STAFF.settings.days.slice(1)] } };
  assert.deepEqual(staffedMinutes(closedMonday, '2026-11-30', 0), []);
  const special = { ...DEFAULT_STAFF, special: { '2026-12-02': { open: 900, close: 1200 }, '2026-12-03': { closed: true } } };
  assert.deepEqual(staffedMinutes(special, '2026-12-02', 2), [[840, 1200]]); // prep 1 hour ahead, like a normal day
  assert.deepEqual(staffedMinutes(special, '2026-12-03', 3), []);
  assert.equal(staffedMinutes({ settings: { days: [] } }, '2026-12-02', 2), null);
});

test('watching: open hours after a 10 minute grace, never in the break or at night', () => {
  assert.equal(watching(wed(10, 5), null), false); // prep just started
  assert.equal(watching(wed(10, 10), null), true);
  assert.equal(watching(wed(13, 59), null), true);
  assert.equal(watching(wed(14), null), false); // break
  assert.equal(watching(wed(16, 30), null), false);
  assert.equal(watching(wed(17, 5), null), false); // just back
  assert.equal(watching(wed(17, 10), null), true);
  assert.equal(watching(wed(21), null), false); // closed
  assert.equal(watching(wed(3), null), false);
  assert.equal(watching(sat(15), null), true); // no break at the weekend
  assert.equal(watching(wed(12), { settings: {} }), false); // unreadable schedule: stay quiet
});

test('kitchenCheck: quiet for 15 minutes in open hours sends one alert', () => {
  const now = wed(12);
  assert.equal(kitchenCheck({ lastSeen: now - SILENT_MS + MIN, state: null, staff: null, now }).alert, null);
  const r = kitchenCheck({ lastSeen: now - SILENT_MS, state: null, staff: null, now });
  assert.equal(r.alert.title, 'Kitchen tablet is not working');
  assert.match(r.alert.body, /since 11:45 AM/);
  assert.ok(r.alert.body.length <= 200);
  assert.deepEqual(r.state, { silentSince: now - SILENT_MS, day: '2026-12-02', at: now });
  // The next checks: no repeat.
  const again = kitchenCheck({ lastSeen: now - SILENT_MS, state: r.state, staff: null, now: now + 5 * MIN });
  assert.deepEqual(again, { alert: null, state: undefined });
});

test('kitchenCheck: quiet in the break or at night sends nothing until people are back', () => {
  const lastSeen = wed(14, 30);
  assert.equal(kitchenCheck({ lastSeen, state: null, staff: null, now: wed(16) }).alert, null);
  const back = kitchenCheck({ lastSeen, state: null, staff: null, now: wed(17, 10) });
  assert.match(back.alert.body, /since 2:30 PM/);
  // Off all night: one alert the next morning, saying it was an earlier day.
  const night = kitchenCheck({ lastSeen: wed(21), state: null, staff: null, now: wed(24 + 10, 15) });
  assert.match(night.alert.body, /since an earlier day/);
});

test('kitchenCheck: still quiet the next day alerts once more', () => {
  const lastSeen = wed(12);
  const first = kitchenCheck({ lastSeen, state: null, staff: null, now: wed(12, 15) });
  assert.equal(kitchenCheck({ lastSeen, state: first.state, staff: null, now: wed(20) }).alert, null);
  const next = kitchenCheck({ lastSeen, state: first.state, staff: null, now: wed(24 + 10, 10) });
  assert.ok(next.alert);
  assert.equal(next.state.day, '2026-12-03');
});

test('kitchenCheck: back after an alert sends "back" once and clears the state', () => {
  const state = { silentSince: wed(11), day: '2026-12-02', at: wed(11, 15) };
  const r = kitchenCheck({ lastSeen: wed(11, 40), state, staff: null, now: wed(11, 41) });
  assert.equal(r.alert.title, 'Kitchen tablet is back');
  assert.equal(r.state, null);
  assert.deepEqual(kitchenCheck({ lastSeen: wed(11, 40), state: null, staff: null, now: wed(11, 41) }), { alert: null, state: undefined });
});

test('kitchenCheck: a tablet that never reported sends nothing', () => {
  assert.deepEqual(kitchenCheck({ lastSeen: undefined, state: null, staff: null, now: wed(12) }), { alert: null, state: undefined });
});
