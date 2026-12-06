import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetCheck, readBudget } from './budget.js';

const msg = (extra = {}) => ({
  budgetDisplayName: 'Tabla',
  costAmount: 5.37,
  costIntervalStart: '2026-12-01T08:00:00Z',
  budgetAmount: 10,
  budgetAmountType: 'SPECIFIED_AMOUNT',
  currencyCode: 'USD',
  ...extra,
});

test('readBudget reads the budget message', () => {
  assert.deepEqual(readBudget(msg({ alertThresholdExceeded: 0.5 })), { cost: 5.37, budget: 10, threshold: 0.5, month: '2026-12', currency: 'USD', name: 'Tabla' });
  assert.equal(readBudget(msg()).threshold, null);
  assert.equal(readBudget(null), null);
  assert.equal(readBudget({ costAmount: 'x' }), null);
});

test('budgetCheck: no threshold passed, no alert', () => {
  assert.deepEqual(budgetCheck(readBudget(msg()), null), { alert: null, state: undefined });
});

test('budgetCheck: one alert per new threshold in a month', () => {
  const half = budgetCheck(readBudget(msg({ alertThresholdExceeded: 0.5 })), null);
  assert.equal(half.alert.title, 'Google Cloud bill passed 50% of budget');
  assert.match(half.alert.body, /^Spent \$5\.37 of the \$10\.00 monthly budget/);
  assert.ok(half.alert.body.length <= 200);
  assert.deepEqual(half.state, { month: '2026-12', threshold: 0.5 });
  // The same status again a few hours later: nothing.
  assert.equal(budgetCheck(readBudget(msg({ alertThresholdExceeded: 0.5 })), half.state).alert, null);
  const over = budgetCheck(readBudget(msg({ costAmount: 10.2, alertThresholdExceeded: 1 })), half.state);
  assert.equal(over.alert.title, 'Google Cloud bill is over budget');
  // A new month starts again.
  const jan = budgetCheck(readBudget(msg({ costIntervalStart: '2027-01-01T08:00:00Z', alertThresholdExceeded: 0.5 })), over.state);
  assert.ok(jan.alert);
});
