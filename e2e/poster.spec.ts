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

test('makes a menu board and offers to update it when the menu changes', async ({ context }) => {
  const page = await openScreen(context, '/manager/screens/tv1');
  await expect(page.getByTestId('slot')).toHaveCount(4);
  await expect(page.getByTestId('menu-changed')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add a picture', exact: true }).click();
  await page.getByTestId('make-poster').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Menu board' }).click();
  await page.getByTestId('poster-group').selectOption({ label: 'Biryani (5)' });
  await expect(page.getByTestId('poster-title')).toHaveValue('Biryani');
  await expect(page.getByTestId('poster-board-line')).toContainText('5 dishes in stock, split across TV 1 and TV 2');
  await expect(page.getByTestId('poster-preview').locator('canvas')).toHaveCount(2);
  await shot(page, 'poster-board-sheet');
  await page.getByTestId('poster-save').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('slot')).toHaveCount(5);
  const pics = await readCollection<Pic>(page, 'pictures');
  const boards = pics.filter((p) => p.poster?.kind === 'board');
  expect(boards.map((p) => p.poster?.side).sort()).toEqual(['left', 'right']);
  const before = boards.map((p) => p.id).sort();

  // The Toast menu changes (a dish sells out): the page offers the update, which swaps in new pictures.
  await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tabla:toastMenu') || '{}');
    const cur = all.current;
    cur.groups.find((g: { id: string }) => g.id === 'biryani').items[0].soldOut = true;
    localStorage.setItem('tabla:toastMenu', JSON.stringify(all));
  });
  await page.reload();
  await expect(page.getByTestId('menu-changed')).toContainText('1 menu board is out of date');
  await shot(page, 'poster-menu-changed');
  await page.getByTestId('menu-changed').getByRole('button', { name: 'Update' }).click();
  await expect(page.getByTestId('menu-changed')).toHaveCount(0);
  const slots = await readCollection<Slot>(page, 'slots');
  const after = await readCollection<Pic>(page, 'pictures');
  const board = slots.find((s) => after.find((p) => p.id === s.pictures.tv1)?.poster?.kind === 'board')!;
  expect([board.pictures.tv1, board.pictures.tv2].sort()).not.toEqual(before);
  // The old board pictures are gone.
  for (const id of before) expect(after.find((p) => p.id === id)).toBeUndefined();
});
