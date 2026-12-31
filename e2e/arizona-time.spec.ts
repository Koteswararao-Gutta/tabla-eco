// Someone in India answers the restaurant's calls and enters orders on their own phone, set to India time.
// They type and see restaurant time, and the kitchen gets exactly what they typed.
import { expect, test } from '@playwright/test';
import { openScreen, readCollection } from './helpers';

const NOW = Date.parse('2027-01-01T22:00:00-07:00'); // Friday 10 PM in Arizona, already Saturday 10:30 AM in India
const DUE = Date.parse('2027-01-02T17:00:00-07:00'); // Saturday 5 PM in Arizona

test('front app on India time: orders and reservations are in Arizona time', async ({ browser }) => {
  const india = await browser.newContext({ timezoneId: 'Asia/Kolkata', viewport: { width: 390, height: 844 } });
  await india.clock.setFixedTime(NOW);
  const phone = await openScreen(india, '/front/catering');
  await phone.getByRole('button', { name: '+ New order' }).click();
  await expect(phone.getByTestId('tz-note')).toHaveCount(0);
  const form = phone.getByRole('dialog', { name: 'New order' });
  await expect(form.getByLabel('Date')).toHaveValue('2027-01-01'); // today at the restaurant, not in India
  await form.getByLabel('Customer name').fill('Meena Rao');
  await form.getByLabel('Phone').fill('602 555 0101');
  await form.getByLabel('Date').fill('2027-01-02');
  await form.getByLabel('Time').fill('17:00');
  await form.getByLabel('Item 1 dish').fill('Samosa');
  await form.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(async () => (await readCollection<{ customerName: string; dueAt: number }>(phone, 'orders')).find((o) => o.customerName === 'Meena Rao')?.dueAt).toBe(DUE);
  await expect(phone.getByLabel('Message')).toContainText(/Sat, Jan 2, 5:00 PM/);
  await phone.goto('/#/front/catering');
  await phone.reload();
  await expect(phone.getByTestId('order-card').filter({ hasText: 'Meena Rao' })).toContainText('5:00 PM');
  if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/india-orders.png` });

  await phone.goto('/#/front/reservations');
  await phone.getByRole('button', { name: '+ Reservation' }).click();
  const res = phone.getByRole('dialog', { name: 'New reservation' });
  await res.getByLabel('Name').fill('Kumar');
  await res.getByLabel('Number of people').fill('4');
  await res.getByLabel('Phone').fill('602 555 0102');
  await res.getByLabel('Date').fill('2027-01-02');
  await res.getByLabel('Time').fill('17:00');
  await res.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(async () => (await readCollection<{ dueAt: number }>(phone, 'reservations')).map((r) => r.dueAt)).toEqual([DUE]);

  // The same data on the restaurant's kitchen tablet.
  const data = await phone.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('tabla:')));
  const here = await browser.newContext({ timezoneId: 'America/Phoenix', viewport: { width: 1280, height: 800 } });
  await here.clock.setFixedTime(NOW);
  await here.addInitScript((d) => d.forEach(([k, v]) => localStorage.setItem(k, v)), data);
  const kitchen = await openScreen(here, '/kitchen');
  await expect(kitchen.getByText('Enter the 4-digit PIN')).toBeVisible();
  for (const n of '1234') await kitchen.getByRole('button', { name: n, exact: true }).click();
  const group = kitchen.getByTestId('kitchen-group').filter({ hasText: 'Meena Rao' });
  await expect(group.getByRole('heading').first()).toHaveText('Tomorrow');
  await expect(group.getByTestId('kitchen-order').filter({ hasText: 'Meena Rao' })).toContainText('5:00 PM');
  await india.close();
  await here.close();
});
