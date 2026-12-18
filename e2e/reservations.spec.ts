import { expect, test, type Page } from '@playwright/test';
import { openScreen } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

const SHOTS = process.env.SHOT_DIR || 'test-results';

async function addReservation(page: Page, r: { name: string; people: string; phone: string; date: string; time: string }) {
  await page.getByRole('button', { name: '+ Reservation' }).click();
  const form = page.getByRole('dialog', { name: 'New reservation' });
  await form.getByLabel('Name').fill(r.name);
  await form.getByLabel('Number of people').fill(r.people);
  await form.getByLabel('Phone').fill(r.phone);
  await form.getByLabel('Date').fill(r.date);
  await form.getByLabel('Time').fill(r.time);
  await form.getByRole('button', { name: 'Save reservation' }).click();
  await expect(form).toHaveCount(0);
}

test('front staff take a reservation; the front app chimes 30 minutes before, the manager app stays quiet', async ({ context }) => {
  // 6:00 PM in Phoenix.
  const front = await context.newPage();
  await front.clock.install({ time: new Date('2026-12-18T18:00:00-07:00') });
  await front.goto('/#/front/catering');
  await front.getByRole('link', { name: 'Reservations' }).click();
  await expect(front.getByRole('heading', { name: 'Reservations' })).toBeVisible();
  await expect(front.getByText('No reservations coming up.')).toBeVisible();

  // Every field is needed.
  await front.getByRole('button', { name: '+ Reservation' }).click();
  await front.getByRole('button', { name: 'Save reservation' }).click();
  await expect(front.getByText('Enter a name.')).toBeVisible();
  await expect(front.getByText('How many people?')).toBeVisible();
  await front.getByRole('button', { name: 'Cancel', exact: true }).click();

  await addReservation(front, { name: 'Sharma', people: '6', phone: '480-555-0101', date: '2026-12-18', time: '19:30' });
  await addReservation(front, { name: 'Patel', people: '2', phone: '480-555-0202', date: '2026-12-19', time: '12:15' });
  const today = front.getByRole('region', { name: 'Today' });
  await expect(today.getByTestId('reservation-card')).toContainText('Sharma');
  await expect(today.getByTestId('reservation-card')).toContainText('6 people');
  await expect(front.getByRole('region', { name: 'Tomorrow' })).toContainText('Patel');
  // 7:30 PM is more than 30 minutes away: no reminder yet.
  await expect(front.getByTestId('reservation-reminder')).toHaveCount(0);
  await front.screenshot({ path: `${SHOTS}/reservations-front-list.png` });

  // The manager app sees the same list.
  const manager = await context.newPage();
  await manager.clock.install({ time: new Date('2026-12-18T19:05:00-07:00') });
  await manager.goto('/#/manager/reservations');
  await expect(manager.getByRole('region', { name: 'Today' })).toContainText('Sharma');
  await manager.screenshot({ path: `${SHOTS}/reservations-manager.png` });

  // 7:05 PM: 25 minutes to go. The front app shows the reminder on every tab (and chimes); the manager app doesn't.
  await front.clock.setSystemTime(new Date('2026-12-18T19:05:00-07:00'));
  await front.clock.runFor(16_000);
  const remind = front.getByTestId('reservation-reminder');
  await expect(remind).toContainText('Sharma, 6 people, 7:30 PM');
  await front.screenshot({ path: `${SHOTS}/reservations-front-reminder.png` });
  await front.getByRole('link', { name: 'Catering' }).click();
  await expect(remind).toBeVisible();
  await front.screenshot({ path: `${SHOTS}/reservations-front-reminder-catering.png` });
  await expect(manager.getByTestId('reservation-reminder')).toHaveCount(0);

  // "Got it" stops it.
  await remind.getByRole('button', { name: 'Got it' }).click();
  await expect(remind).toHaveCount(0);

  // They arrive: one tap.
  await front.getByRole('link', { name: 'Reservations' }).click();
  await front.getByRole('region', { name: 'Today' }).getByTestId('reservation-card').click();
  const details = front.getByRole('dialog', { name: 'Reservation' });
  await expect(details.getByRole('link', { name: 'Call 480-555-0101' })).toBeVisible();
  await front.screenshot({ path: `${SHOTS}/reservations-details.png` });
  await details.getByRole('button', { name: '✓ They arrived' }).click();
  await expect(front.getByRole('region', { name: 'Today' })).toContainText('✓ Arrived');

  // Cancel tomorrow's, then Undo.
  await front.getByRole('region', { name: 'Tomorrow' }).getByTestId('reservation-card').click();
  await details.getByRole('button', { name: 'Cancel reservation' }).click();
  await expect(front.getByRole('region', { name: 'Tomorrow' })).toHaveCount(0);
  await front.getByRole('button', { name: 'Undo' }).click();
  await expect(front.getByRole('region', { name: 'Tomorrow' })).toContainText('Patel');
});

test('the kitchen never shows reservations', async ({ context }) => {
  const page = await openScreen(context, '/kitchen');
  await expect(page.getByText('Reservations')).toHaveCount(0);
});
