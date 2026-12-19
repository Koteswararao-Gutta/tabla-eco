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

  // 7:05 PM: 25 minutes to go. The front app shows a big reminder on every tab (and rings); the manager app doesn't.
  await front.getByRole('link', { name: 'Catering' }).click();
  await front.clock.setSystemTime(new Date('2026-12-18T19:05:00-07:00'));
  await front.clock.runFor(16_000);
  const remind = front.getByTestId('reservation-reminder');
  await expect(remind).toContainText('Reservation in 25 min');
  await expect(remind).toContainText('Sharma');
  await expect(remind).toContainText('6 people · 7:30 PM');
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

// ---------- the whole feature, step by step ----------

const T = (hhmm: string, day = '2026-12-18') => new Date(`${day}T${hhmm}:00-07:00`);

/** Counts the bell's notes on a page (every note is one oscillator start). */
async function countNotes(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __notes: number };
    w.__notes = 0;
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...a: [number?]) {
      w.__notes++;
      return start.apply(this, a);
    };
  });
}
const notes = (page: Page) => page.evaluate(() => (window as unknown as { __notes: number }).__notes);

async function frontAt(context: import('@playwright/test').BrowserContext, time: Date, path = '/front/reservations') {
  const page = await context.newPage();
  await countNotes(page);
  await page.clock.install({ time });
  await page.goto('/#' + path);
  await page.mouse.click(5, 5); // the one tap browsers need before sound
  return page;
}

test('form: checks every field, warns about a past time, edits keep the list right', async ({ context }) => {
  const page = await frontAt(context, T('17:00'));
  await page.getByRole('button', { name: '+ Reservation' }).click();
  const form = page.getByRole('dialog', { name: 'New reservation' });
  await form.getByLabel('Name').fill('Kumar');
  await form.getByLabel('Number of people').fill('0');
  await form.getByLabel('Phone').fill('555');
  await form.getByLabel('Time').fill('16:00');
  await expect(form.getByText('This time has already passed. Did you mean tomorrow?')).toBeVisible();
  await form.getByRole('button', { name: 'Save reservation' }).click();
  await expect(form.getByText('Enter a whole number, 1 or more.')).toBeVisible();
  await expect(form.getByText('Check the phone number.')).toBeVisible();
  // Letters never get into the people box.
  await form.getByLabel('Number of people').fill('');
  await form.getByLabel('Number of people').pressSequentially('4a');
  await expect(form.getByLabel('Number of people')).toHaveValue('4');
  await form.getByLabel('Phone').fill('(480) 555-0303');
  await form.getByLabel('Time').fill('20:00');
  await form.getByRole('button', { name: 'Save reservation' }).click();
  await expect(form).toHaveCount(0);
  const card = page.getByRole('region', { name: 'Today' }).getByTestId('reservation-card');
  await expect(card).toContainText('8:00 PM');
  await expect(card).toContainText('4 people');

  // Closing a half-filled form asks first.
  await page.getByRole('button', { name: '+ Reservation' }).click();
  await page.getByRole('dialog', { name: 'New reservation' }).getByLabel('Name').fill('Half');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('dialog', { name: 'New reservation' })).toHaveCount(0);
  await expect(page.getByTestId('reservation-card')).toHaveCount(1);

  // Edit: move it to tomorrow, 2 people. It moves to Tomorrow.
  await card.click();
  await page.getByRole('dialog', { name: 'Reservation' }).getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit reservation' });
  await expect(edit.getByLabel('Name')).toHaveValue('Kumar');
  await edit.getByLabel('Number of people').fill('2');
  await edit.getByLabel('Date').fill('2026-12-19');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Today' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Tomorrow' })).toContainText('2 people');
  // The manager app sees the change.
  const manager = await context.newPage();
  await manager.goto('/#/manager/reservations');
  await expect(manager.getByRole('link', { name: 'Reservations', exact: true })).toBeVisible();
  await expect(manager.getByTestId('reservation-card')).toContainText('Kumar');
});

test('the bell rings over and over until Got it, on every front device, and survives a reload', async ({ context }) => {
  const a = await frontAt(context, T('18:50'));
  await a.getByRole('button', { name: '+ Reservation' }).click();
  const form = a.getByRole('dialog', { name: 'New reservation' });
  await form.getByLabel('Name').fill('Reddy');
  await form.getByLabel('Number of people').fill('8');
  await form.getByLabel('Phone').fill('480-555-0404');
  await form.getByLabel('Time').fill('19:30');
  await form.getByRole('button', { name: 'Save reservation' }).click();
  // 40 minutes away: quiet.
  await a.clock.runFor(20_000);
  await expect(a.getByTestId('reservation-reminder')).toHaveCount(0);
  expect(await notes(a)).toBe(0);

  // 7:00 PM: 30 minutes to go. It rings, and keeps ringing.
  await a.clock.setSystemTime(T('19:00'));
  await a.clock.runFor(16_000);
  await expect(a.getByTestId('reservation-reminder')).toContainText('Reservation in 30 min');
  const first = await notes(a);
  expect(first).toBeGreaterThan(0);
  await a.clock.runFor(60_000);
  const later = await notes(a);
  expect(later).toBeGreaterThan(first + 50); // a ring every few seconds, several tones each

  // A second front device, and a reload of the first: both still show it.
  const b = await frontAt(context, T('19:01'), '/front/catering');
  await expect(b.getByTestId('reservation-reminder')).toContainText('Reddy');
  await a.reload();
  await expect(a.getByTestId('reservation-reminder')).toContainText('Reddy');
  // The manager app never shows it.
  const manager = await context.newPage();
  await manager.clock.install({ time: T('19:01') });
  await manager.goto('/#/manager/catering');
  await expect(manager.getByRole('heading', { name: 'Catering' })).toBeVisible();
  await expect(manager.getByTestId('reservation-reminder')).toHaveCount(0);

  // Got it on device B stops both. No more notes after that.
  await b.getByRole('button', { name: 'Got it' }).click();
  await expect(b.getByTestId('reservation-reminder')).toHaveCount(0);
  await expect(a.getByTestId('reservation-reminder')).toHaveCount(0);
  const after = await notes(b);
  await b.clock.runFor(30_000);
  expect(await notes(b)).toBeLessThanOrEqual(after + 18); // at most the ring already playing finishes

  // Moved to later (8:30 PM): it rings again 30 minutes before the new time.
  await b.getByRole('link', { name: 'Reservations' }).click();
  await b.getByTestId('reservation-card').click();
  await b.getByRole('dialog', { name: 'Reservation' }).getByRole('button', { name: 'Edit' }).click();
  await b.getByRole('dialog', { name: 'Edit reservation' }).getByLabel('Time').fill('20:30');
  await b.getByRole('dialog', { name: 'Edit reservation' }).getByRole('button', { name: 'Save changes' }).click();
  await b.clock.runFor(16_000);
  await expect(b.getByTestId('reservation-reminder')).toHaveCount(0);
  await b.clock.setSystemTime(T('20:00'));
  await b.clock.runFor(16_000);
  await expect(b.getByTestId('reservation-reminder')).toContainText('8:30 PM');

  // "They arrived" stops it too (here the card is tapped away with Got it, then Arrived is marked).
  await b.getByRole('button', { name: 'Got it' }).click();
  await b.getByTestId('reservation-card').click();
  await b.getByRole('button', { name: '✓ They arrived' }).click();
  await expect(b.getByTestId('reservation-card')).toContainText('✓ Arrived');
});

test('a reservation taken for less than 30 minutes away does not ring (the person just booked it)', async ({ context }) => {
  const page = await frontAt(context, T('19:00'));
  await page.getByRole('button', { name: '+ Reservation' }).click();
  const f = page.getByRole('dialog', { name: 'New reservation' });
  await f.getByLabel('Name').fill('Walk-in call');
  await f.getByLabel('Number of people').fill('2');
  await f.getByLabel('Phone').fill('480-555-0606');
  await f.getByLabel('Time').fill('19:15');
  await f.getByRole('button', { name: 'Save reservation' }).click();
  await page.clock.runFor(16_000);
  await expect(page.getByTestId('reservation-card')).toContainText('in 15 min');
  await expect(page.getByTestId('reservation-reminder')).toHaveCount(0);
  expect(await notes(page)).toBe(0);
});

test('arrived, cancelled and long-past reservations never ring; Past lists them; Book it again', async ({ context }) => {
  const page = await frontAt(context, T('11:00'));
  const add = async (name: string, time: string) => {
    await page.getByRole('button', { name: '+ Reservation' }).click();
    const f = page.getByRole('dialog', { name: 'New reservation' });
    await f.getByLabel('Name').fill(name);
    await f.getByLabel('Number of people').fill('3');
    await f.getByLabel('Phone').fill('480-555-0505');
    await f.getByLabel('Time').fill(time);
    await f.getByRole('button', { name: 'Save reservation' }).click();
    await expect(f).toHaveCount(0);
  };
  await add('Arrives', '12:20');
  await add('Cancels', '12:25');
  await add('Both', '12:20');
  await page.clock.setSystemTime(T('12:00'));
  // Three at once: one card for both, still ringing.
  await page.clock.runFor(16_000);
  await expect(page.getByTestId('reservation-reminder')).toContainText('3 reservations coming up');
  await page.screenshot({ path: `${SHOTS}/reservations-three-at-once.png` });
  await page.getByRole('button', { name: 'Got it' }).click();

  const open = (name: string) => page.getByRole('region', { name: 'Today' }).getByTestId('reservation-card').filter({ hasText: name }).click();
  await open('Arrives');
  await page.getByRole('button', { name: '✓ They arrived' }).click();
  await open('Arrives');
  await expect(page.getByRole('button', { name: 'Not arrived yet' })).toBeVisible();
  await page.keyboard.press('Escape');
  await open('Cancels');
  await page.getByRole('button', { name: 'Cancel reservation' }).click();
  await expect(page.getByRole('region', { name: 'Today' })).not.toContainText('Cancels');

  // Past and cancelled.
  await page.getByRole('button', { name: /Past and cancelled \(1\)/ }).click();
  const pastList = page.getByRole('region', { name: 'Past and cancelled' });
  await expect(pastList).toContainText('Cancels');
  await pastList.getByTestId('reservation-card').click();
  await page.getByRole('button', { name: 'Book it again' }).click();
  await expect(page.getByRole('region', { name: 'Today' })).toContainText('Cancels');

  // An hour and a bit after its time, a reservation nobody answered stops by itself.
  await page.clock.setSystemTime(T('13:30'));
  await page.clock.runFor(16_000);
  await expect(page.getByTestId('reservation-reminder')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/reservations-full-list.png` });
});

test('front app offers phone alerts on Reservations; the manager app does not', async ({ context }) => {
  const front = await openScreen(context, '/front/reservations');
  await expect(front.getByTestId('alerts')).toContainText('30 minutes before each reservation');
  const manager = await openScreen(context, '/manager/reservations');
  await expect(manager.getByRole('heading', { name: 'Reservations' })).toBeVisible();
  await expect(manager.getByTestId('alerts')).toHaveCount(0);
});
