// Kitchen "Recall": an order marked completed by mistake goes back on the list after Undo is gone.
import { expect, test } from '@playwright/test';
import { readCollection } from './helpers';

test('kitchen Recall puts the last completed order back on the open list', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 800, height: 1280 } });
  await context.addInitScript(() => {
    if (localStorage.getItem('tabla:singletons')) return;
    const days = Array.from({ length: 7 }, () => ({ closed: true })); // no full-screen alarm
    localStorage.setItem('tabla:singletons', JSON.stringify({ staffConfig: { id: 'staffConfig', settings: { days } } }));
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-11-18T10:00:00-07:00') });
  await page.goto('/#/kitchen');
  await expect(page.getByText('Enter the 4-digit PIN')).toBeVisible();
  await page.evaluate(() => {
    const now = Date.now();
    const H = 3600_000;
    const o = (id: string, name: string, dueAt: number, extra = {}) => ({ id, customerName: name, phone: '555', type: 'pickup', items: 'Samosa, 20', status: 'open', createdAt: now, updatedAt: now, dueAt, ...extra });
    localStorage.setItem('tabla:orders', JSON.stringify({
      a: o('a', 'Only Open', now + 5 * H),
      b: o('b', 'Done Yesterday', now - 20 * H, { status: 'completed', completedAt: now - 21 * H }),
      c: o('c', 'Cancelled One', now + 6 * H, { status: 'cancelled', cancelledAt: now, completedAt: null }),
    }));
  });
  await page.reload();
  for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click();

  await page.getByRole('article', { name: 'Order for Only Open' }).dblclick();
  await expect(page.locator('.k-undo')).toContainText('Marked completed: Only Open');
  await page.clock.runFor(7000);
  await expect(page.locator('.k-undo')).toHaveCount(0);
  await expect(page.getByText('No open orders right now.')).toBeVisible();

  // Works with an empty list; the last completed order comes first, a cancelled one is never offered.
  await page.getByRole('button', { name: '↺ Recall' }).click();
  const rows = page.getByTestId('kitchen-recall-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Only Open');
  await expect(rows.nth(1)).toContainText('Done Yesterday');
  await page.getByRole('button', { name: 'Recall Only Open' }).dblclick();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'Order for Only Open' })).toBeVisible();
  await expect(page.locator('.k-undo')).toContainText('Back on the list: Only Open');
  await expect(page.locator('.k-undo').getByRole('button')).toHaveCount(0);
  const saved = (await readCollection<{ id: string; status: string; completedAt: number | null }>(page, 'orders')).find((o) => o.id === 'a')!;
  expect(saved.status).toBe('open');
  expect(saved.completedAt).toBeNull();
  await context.close();
});
