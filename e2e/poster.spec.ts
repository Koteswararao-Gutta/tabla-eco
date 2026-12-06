import { expect, test, type Page } from '@playwright/test';
import { openScreen, readCollection } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

type Slot = { id: string; order: number; kind?: string; seconds: number; pictures: Record<string, string> };
type Pic = { id: string; name: string; poster?: { kind: string; side: string; groupId?: string; menuKey?: string } | null };

test('makes a special poster for TV 1 and TV 2 from a menu dish', async ({ context }) => {
  const page = await openScreen(context, '/manager/screens/tv1');
  await expect(page.getByTestId('slot')).toHaveCount(4);
  await page.getByRole('button', { name: 'Add a picture between 1 and 2' }).click();
  await page.getByTestId('make-poster').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'Make a poster' })).toBeVisible();
  await page.getByTestId('poster-search').fill('goat biry');
  await page.getByTestId('poster-hits').getByRole('button', { name: /Goat Dum Biryani/ }).click();
  await expect(page.getByTestId('poster-name')).toHaveValue('Goat Dum Biryani');
  await expect(page.getByTestId('poster-photo-note')).toContainText('no menu photo');
  await sheet.getByLabel('Price (optional)').fill('$18.99');
  await sheet.getByLabel('When (optional)').fill('Saturday & Sunday only');
  await expect(page.getByTestId('poster-preview').locator('canvas')).toHaveCount(2);
  await shot(page, 'poster-special-sheet');
  await page.getByTestId('poster-save').click();
  await expect(sheet).toBeHidden();

  await expect(page.getByTestId('slot')).toHaveCount(5);
  const slots = await readCollection<Slot>(page, 'slots');
  const made = slots.find((s) => s.kind === 'special' && s.pictures.tv1 && s.pictures.tv2 && !['slot-special'].includes(s.id))!;
  expect(made).toBeTruthy();
  const pics = await readCollection<Pic>(page, 'pictures');
  expect(pics.find((p) => p.id === made.pictures.tv1)?.poster).toMatchObject({ kind: 'special', side: 'left' });
  expect(pics.find((p) => p.id === made.pictures.tv2)?.poster).toMatchObject({ kind: 'special', side: 'right' });
  // Placed after picture 1.
  const order = slots.sort((a, b) => a.order - b.order).map((s) => s.id);
  expect(order[1]).toBe(made.id);
});

const setMenu = (page: Page, fn: string) =>
  page.evaluate((src) => {
    const all = JSON.parse(localStorage.getItem('tabla:toastMenu') || '{}');
    const biryani = all.current.groups.find((g: { id: string }) => g.id === 'biryani');
    new Function('g', src)(biryani);
    all.current.changedAt = Date.now();
    localStorage.setItem('tabla:toastMenu', JSON.stringify(all));
  }, fn);

/** Lets the kitchen tablet see the change, then moves its clock past the settle time. */
const tick = async (kitchen: Page) => {
  await kitchen.waitForTimeout(800);
  await kitchen.clock.runFor(65_000);
  for (let i = 0; i < 10; i++) {
    await kitchen.waitForTimeout(300);
    await kitchen.clock.runFor(1_000);
  }
};

const boardSlot = async (page: Page) => {
  const slots = await readCollection<Slot>(page, 'slots');
  const pics = await readCollection<Pic>(page, 'pictures');
  const board = slots.filter((s) => pics.find((p) => p.id === s.pictures.tv1)?.poster?.kind === 'board');
  return { slots: board, pics };
};

test('a menu board keeps up with the menu by itself, and a re-laid-out board can be undone', async ({ context }) => {
  const page = await openScreen(context, '/manager/screens/tv1');
  await expect(page.getByTestId('slot')).toHaveCount(4);
  await page.getByRole('button', { name: 'Add a picture', exact: true }).click();
  await page.getByTestId('make-poster').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Menu board' }).click();
  await page.getByTestId('poster-group').selectOption({ label: 'Biryani (5)' });
  await expect(page.getByTestId('poster-title')).toHaveValue('Biryani');
  await expect(page.getByTestId('poster-board-line')).toContainText('5 dishes, split across TV 1 and TV 2');
  await expect(page.getByTestId('poster-preview').locator('canvas')).toHaveCount(2);
  await shot(page, 'poster-board-sheet');
  await page.getByTestId('poster-save').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('slot')).toHaveCount(5);
  const first = await boardSlot(page);
  expect(first.slots).toHaveLength(1);
  const made = first.pics.find((p) => p.id === first.slots[0].pictures.tv1)!.poster as unknown as { boardId: string; layout: unknown };
  expect(made.boardId).toBeTruthy();

  // The kitchen tablet runs the updates. A dish sells out: drawn again quietly, same layout, no Undo.
  const kitchen = await context.newPage();
  await kitchen.clock.install();
  await kitchen.goto('/#/kitchen');
  await setMenu(page, 'g.items[0].soldOut = true;');
  await tick(kitchen);
  await expect.poll(async () => (await boardSlot(page)).slots[0]?.pictures.tv1, { timeout: 15_000 }).not.toBe(first.slots[0].pictures.tv1);
  const second = await boardSlot(page);
  const redrawn = second.pics.find((p) => p.id === second.slots[0].pictures.tv1)!.poster as Record<string, unknown>;
  expect(redrawn.boardId).toBe(made.boardId);
  expect(redrawn.layout).toEqual(made.layout);
  expect(redrawn.auto).toBeUndefined();
  // The old pictures are gone.
  expect(second.pics.find((p) => p.id === first.slots[0].pictures.tv1)).toBeUndefined();

  // A new dish: laid out again (on the live app by Claude, checked, then live), with Undo on the manager phone.
  await setMenu(page, "g.items.push({ id: 'biryani-new', name: 'Ulavacharu Chicken Biryani', description: '', price: 16.99 });");
  await tick(kitchen);
  await expect.poll(async () => (await boardSlot(page)).slots[0]?.pictures.tv1, { timeout: 15_000 }).not.toBe(second.slots[0].pictures.tv1);
  const third = await boardSlot(page);
  const auto = third.pics.find((p) => p.id === third.slots[0].pictures.tv1)!.poster as Record<string, unknown>;
  expect(auto).toMatchObject({ auto: true, replaced: second.slots[0].pictures.tv1 });
  await page.reload();
  await expect(page.getByTestId('board-undo')).toContainText('Biryani menu board was updated by itself');
  await shot(page, 'poster-board-undo');
  await page.getByTestId('board-undo').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('board-undo')).toHaveCount(0);
  const fourth = await boardSlot(page);
  expect(fourth.slots[0].pictures).toEqual(second.slots[0].pictures);
  // After Undo it stays put for this menu, even with the kitchen tablet running.
  await tick(kitchen);
  await page.waitForTimeout(1500);
  expect((await boardSlot(page)).slots[0].pictures).toEqual(second.slots[0].pictures);
});
