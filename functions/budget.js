// Google Cloud budget alert: the budget on the billing account posts its status to the Pub/Sub topic
// BUDGET_TOPIC several times a day. The phones get one alert each time spending passes a new threshold
// (e.g. 50%, 90%, 100% of the budget) in a month; the repeats in between are ignored.
// Kept free of Firebase so it can be tested on its own.

import { APP_LINK } from './reminders.js';

export const BUDGET_TOPIC = 'budget-alerts';

const num = (x) => typeof x === 'number' && Number.isFinite(x);

/** The budget message's data, or null when it can't be read. */
export function readBudget(json) {
  if (!json || typeof json !== 'object') return null;
  const { costAmount, budgetAmount, alertThresholdExceeded, costIntervalStart, currencyCode, budgetDisplayName } = json;
  if (!num(costAmount) || !num(budgetAmount)) return null;
  return {
    cost: costAmount,
    budget: budgetAmount,
    threshold: num(alertThresholdExceeded) ? alertThresholdExceeded : null,
    month: typeof costIntervalStart === 'string' ? costIntervalStart.slice(0, 7) : '',
    currency: typeof currencyCode === 'string' ? currencyCode : 'USD',
    name: typeof budgetDisplayName === 'string' ? budgetDisplayName : '',
  };
}

const money = (n, currency) => {
  try {
    return n.toLocaleString('en-US', { style: 'currency', currency });
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
};

/**
 * `msg` from readBudget, `state` = { month, threshold } last alerted (or null). Returns { alert, state }:
 * the alert to send (or null) and the state to save (undefined = leave it).
 */
export function budgetCheck(msg, state) {
  if (!msg || msg.threshold === null) return { alert: null, state: undefined };
  const sameMonth = state && state.month === msg.month;
  if (sameMonth && num(state.threshold) && msg.threshold <= state.threshold) return { alert: null, state: undefined };
  const pct = Math.round(msg.threshold * 100);
  return {
    alert: {
      title: pct >= 100 ? 'Google Cloud bill is over budget' : `Google Cloud bill passed ${pct}% of budget`,
      body: `Spent ${money(msg.cost, msg.currency)} of the ${money(msg.budget, msg.currency)} monthly budget for the Tabla app. Details: console.cloud.google.com > Billing.`,
      link: APP_LINK, // tapping opens the app (a link elsewhere would replace an open app window)
    },
    state: { month: msg.month, threshold: msg.threshold },
  };
}
