// Catering "Ready": an order the kitchen finished stays on the Orders list until it is paid or the day ends.
import { expect, test } from '@playwright/test';
import { openScreen } from './helpers';

const SHOTS = process.env.SHOT_DIR || 'test-results/catering-ready-shots';
const NOON = new Date('2026-11-18T12:00:00-07:00');
const H = 3600_000;

test('a finished order stays in Ready until paid; the rest move to History, still unpaid, at midnight', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.clock.install({ time: NOON });
  const page = await openScreen(context, '/front/catering');
  await expect(page.getByText('Priya Sharma')).toBeVisible();
  await page.evaluate(
    ({ now, H }) => {
      const o = (id: string, customerName: string, dueAt: number, type = 'pickup') => ({ id, customerName, phone: '', dueAt, type, address: '12 Oak St', people: 20, items: 'Samosa, 40', status: 'open', createdAt: now, updatedAt: now });
      const orders = { a: o('a', 'Pays At Pickup', now + H), b: o('b', 'Never Paid', now + 2 * H, 'delivery'), c: o('c', 'Paid Before', now + 3 * H), d: o('d', 'Still Cooking', now + 4 * H) };
      const amounts = { a: { id: 'a', amount: 300, paid: false, updatedAt: now }, b: { id: 'b', amount: 200, paid: false, updatedAt: now }, c: { id: 'c', amount: 150, paid: true, paidAt: now - 24 * H, method: 'card', takenBy: 'Siri', updatedAt: now } };
      localStorage.setItem('tabla:orders', JSON.stringify(orders));
      localStorage.setItem('tabla:orderAmounts', JSON.stringify(amounts));
      // No staff hours, so the kitchen's 1-hour alarm stays quiet.
      localStorage.setItem('tabla:singletons', JSON.stringify({ ...JSON.parse(localStorage.getItem('tabla:singletons') || '{}'), staffConfig: { id: 'staffConfig', settings: { days: Array.from({ length: 7 }, () => ({ closed: true })) } } }));
    },
    { now: NOON.getTime(), H },
  );
  await page.reload();
  await expect(page.getByTestId('order-card')).toHaveCount(4);
  const ready = page.getByRole('region', { name: 'Ready' });
  await expect(ready).toHaveCount(0);

  // The kitchen finishes three of them: they move up to Ready on the phone by themselves.
  const kitchen = await openScreen(context, '/kitchen');
  await kitchen.setViewportSize({ width: 1280, height: 800 });
  for (const d of '1234') await kitchen.getByRole('button', { name: d, exact: true }).click();
  for (const name of ['Pays At Pickup', 'Never Paid', 'Paid Before']) {
    await kitchen.getByRole('article', { name: `Order for ${name}` }).click({ position: { x: 20, y: 20 } });
    await kitchen.getByRole('dialog', { name }).getByRole('button', { name: /Mark completed/ }).click();
    await expect(kitchen.getByRole('article', { name: `Order for ${name}` })).toHaveCount(0);
    await kitchen.clock.runFor(1000); // past the double-tap guard
  }
  const cards = ready.getByTestId('order-card');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('Pays At Pickup');
  await expect(cards.nth(0)).toContainText('✓ Ready');
  await expect(cards.nth(0)).toContainText('Unpaid');
  await expect(cards.nth(2)).toContainText('$150 · Paid');
  await expect(page.getByRole('region', { name: 'Today' }).getByTestId('order-card')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^History/ })).toHaveText('History');
  await page.screenshot({ path: `${SHOTS}/front-ready.png` });

  // Marked paid: straight to History.
  await cards.nth(0).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark paid', exact: true }).click();
  const pay = page.getByRole('dialog', { name: 'Mark paid' });
  await pay.getByRole('button', { name: 'Cash' }).click();
  await pay.getByLabel('Taken by').selectOption('Siri');
  await pay.getByRole('button', { name: '✓ Mark paid' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^History/ })).toHaveText('History (1)');

  // Just before midnight the others are still there; after it they are in History, and the unpaid one under Unpaid.
  await page.clock.fastForward('11:55:00');
  await expect(cards).toHaveCount(2);
  await page.clock.fastForward('10:00');
  await expect(ready).toHaveCount(0);
  await page.getByRole('button', { name: /^History/ }).click();
  const past = page.getByRole('region', { name: 'History' });
  await expect(past.getByTestId('order-card')).toHaveCount(3);
  await expect(past.getByRole('button', { name: /Never Paid/ })).toContainText('Unpaid');
  await page.screenshot({ path: `${SHOTS}/front-history-next-day.png`, fullPage: true });
  await page.getByTestId('unpaid-filter').click();
  await expect(page.getByTestId('unpaid-list').getByTestId('order-card')).toHaveCount(1);
  await expect(page.getByTestId('unpaid-list')).toContainText('Never Paid');
  await context.close();
});
