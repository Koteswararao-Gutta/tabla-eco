import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onResRing, planResReminder, RES_REMIND_MS, resAlertFor, shouldScheduleRes } from './reservations.js';

const H = 60 * 60_000;
const now = Date.UTC(2026, 11, 19, 0, 0); // 5:00 PM in Phoenix
const r = { name: 'Sharma', phone: '480-555-0101', people: 6, status: 'booked', dueAt: now + 2.5 * H };

test('rings 30 minutes before, right away when closer, never for arrived, cancelled or past', () => {
  assert.equal(planResReminder('a', r, now).at, r.dueAt - RES_REMIND_MS);
  assert.equal(planResReminder('a', { ...r, dueAt: now + 10 * 60_000 }, now).at, now);
  assert.equal(planResReminder('a', { ...r, status: 'arrived' }, now), null);
  assert.equal(planResReminder('a', { ...r, status: 'cancelled' }, now), null);
  assert.equal(planResReminder('a', { ...r, dueAt: now - 1 }, now), null);
});

test('only a new booking or a new time sets the alarm', () => {
  assert.equal(shouldScheduleRes(null, r), true);
  assert.equal(shouldScheduleRes(r, { ...r, frontAckFor: r.dueAt }), false);
  assert.equal(shouldScheduleRes(r, { ...r, dueAt: r.dueAt + H }), true);
  assert.equal(shouldScheduleRes({ ...r, status: 'cancelled' }, r), true);
  assert.equal(shouldScheduleRes(r, { ...r, status: 'arrived' }), false);
});

test('checks again when it rings', () => {
  const task = { dueAt: r.dueAt };
  const ring = r.dueAt - RES_REMIND_MS;
  assert.equal(onResRing(r, task, ring), 'send');
  assert.equal(onResRing({ ...r, status: 'arrived' }, task, ring), 'skip');
  assert.equal(onResRing({ ...r, dueAt: r.dueAt + H }, task, ring), 'skip');
  assert.equal(onResRing({ ...r, remindedFor: r.dueAt }, task, ring), 'skip');
  assert.equal(onResRing(r, task, r.dueAt - 2 * H), 'later');
  assert.equal(onResRing({ ...r, frontAckFor: r.dueAt }, task, ring), 'skip'); // Got it, or booked < 30 min ahead
  assert.equal(onResRing({ ...r, frontAckFor: r.dueAt - H }, task, ring), 'send'); // acknowledged an older time
});

test('the alert says who, how many and when', () => {
  const a = resAlertFor(r, r.dueAt - RES_REMIND_MS);
  assert.equal(a.title, 'Reservation in 30 min');
  assert.equal(a.body, 'Sharma, 6 people at 7:30 PM');
  assert.match(a.link, /front\/#\/front\/reservations$/);
});
