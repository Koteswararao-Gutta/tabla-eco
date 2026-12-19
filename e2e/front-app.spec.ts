import { expect, test } from '@playwright/test';
import { openScreen } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

const SHOTS = process.env.SHOT_DIR || 'test-results';

test('front app: Catering and Reservations only; no Screens, no Staff, no ☰, no PIN', async ({ context }) => {
  const page = await openScreen(context, '/front');
  await expect(page).toHaveURL(/#\/front\/catering$/);
  // Two tabs: Catering and Reservations.
  await expect(page.getByRole('heading', { name: 'Catering' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Catering', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reservations', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'More' })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/front-catering.png` });

  // Front staff take payments: Mark paid works, and "Taken by" lists the staff from the Staff tab.
  await page.getByTestId('unpaid-filter').click();
  await page.getByRole('region', { name: 'Unpaid' }).getByRole('button', { name: /Rahul Verma/ }).click();
  const details = page.getByRole('dialog', { name: 'Order details' });
  await details.getByRole('button', { name: 'Mark paid', exact: true }).click();
  const pay = page.getByRole('dialog', { name: 'Mark paid' });
  await pay.getByLabel('Taken by').selectOption('Tarun');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Staff links typed by hand go back to Catering.
  await page.goto(page.url().replace(/#.*/, '#/front/staff'));
  await expect(page).toHaveURL(/#\/front\/catering$/);

  // No Screens: no tab, and a typed Screens link goes back to Catering too.
  await expect(page.getByRole('link', { name: 'Screens', exact: true })).toHaveCount(0);
  await page.goto(page.url().replace(/#.*/, '#/front/screens/tv1'));
  await expect(page).toHaveURL(/#\/front\/catering$/);
});

test('manager app: every tab opens with no PIN', async ({ context }) => {
  const page = await openScreen(context, '/manager/catering');
  await page.getByRole('link', { name: 'Screens', exact: true }).click();
  await expect(page.getByTestId('tile-tv1')).toBeVisible();
  await page.getByTestId('tile-tv1').click();
  await expect(page.getByTestId('view-only')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Add a picture between|Add a picture at the end|Picture 1: options/ }).first()).toBeVisible();

  // Staff is in ☰ More, not a tab.
  await expect(page.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByTestId('staff').click();
  await expect(page.getByTestId('staff-planner')).toBeVisible();
  await expect(page).toHaveURL(/#\/manager\/more\/staff$/);
  await page.screenshot({ path: `${SHOTS}/manager-staff-in-more.png` });
  await page.getByRole('link', { name: '‹ More' }).click();
  // An old Staff link still opens it.
  await page.goto(page.url().replace(/#.*/, '#/manager/staff'));
  await expect(page).toHaveURL(/#\/manager\/more\/staff$/);
  await expect(page.getByTestId('staff-planner')).toBeVisible();

  await page.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page.getByTestId('analytics')).toBeVisible();
  await expect(page.getByText('Manager PIN')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/manager-more.png` });
});

test('Zelle QR code opens full-screen in the front and manager apps; never in the kitchen; no Refresh', async ({ context }) => {
  // Staff hours "closed", so a sample order due within the hour can't cover the kitchen keypad with the
  // full-screen alarm.
  await context.addInitScript(() => {
    if (localStorage.getItem('tabla:singletons')) return;
    const days = Array.from({ length: 7 }, () => ({ closed: true }));
    localStorage.setItem('tabla:singletons', JSON.stringify({ staffConfig: { id: 'staffConfig', settings: { days } } }));
  });
  for (const path of ['/front/catering', '/manager/catering']) {
    const page = await openScreen(context, path);
    await expect(page.getByRole('heading', { name: 'Catering' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Zelle QR code' }).click();
    const qr = page.getByRole('dialog', { name: 'Zelle QR code' });
    await expect(qr).toBeVisible();
    const img = qr.getByRole('img');
    // The picture loaded, at its own size (shown unchanged), and fills most of the screen width.
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(795);
    expect((await img.boundingBox())!.width).toBeGreaterThan(350);
    await page.screenshot({ path: `${SHOTS}/zelle-${path.split('/')[1]}.png` });
    await qr.getByRole('button', { name: 'Close' }).click();
    await expect(qr).toHaveCount(0);
    await page.close();
  }

  const page = await openScreen(context, '/kitchen');
  for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lock' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zelle QR code' })).toHaveCount(0);
});
