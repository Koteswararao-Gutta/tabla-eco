// Poster maker: the plain rules behind a menu board or a special poster (no drawing here, so it can be tested).
import type { ToastMenu } from '@shared/data';

export type MenuGroup = NonNullable<ToastMenu['groups']>[number];
export type MenuItem = MenuGroup['items'][number] & { image?: string | null };

/** One line of a board. */
export interface BoardRow {
  id: string;
  name: string;
  price: string;
  /** true: red non-veg mark, false: green veg mark, null: no mark (drinks, a group with no meat at all). */
  nonVeg: boolean | null;
}

/** One TV of a board. */
export interface BoardSide {
  rows: BoardRow[];
  /** Up to two dish ids whose photos go next to the list. */
  photoIds: string[];
}

/** Most lines one TV shows; a longer group fills more spots (parts). */
export const MAX_ROWS_PER_SIDE = 12;

const MEAT = /\b(chicken|goat|lamb|mutton|fish|shrimp|prawns?|egg|eggs|keema|apollo|seafood|non[- ]?veg)\b/i;
const NO_MARKS = /\b(drinks?|beverages?|lassi|tea|chai|coffee|biscuits?|sodas?)\b/i;

/** "121. Hyderabadi Veg Dum Biryani" -> "Hyderabadi Veg Dum Biryani": menu numbers and stray spaces go. */
export function cleanName(name: string): string {
  return name
    .replace(/^\s*\d+\s*[.)-]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "$18.99", or '' when there is no price. */
export function priceText(price: number | null | undefined): string {
  return typeof price === 'number' && Number.isFinite(price) && price > 0 ? '$' + price.toFixed(2) : '';
}

/** Whether a dish gets the red non-veg mark, from its name (and the group's name). */
export function isNonVeg(name: string, groupName = ''): boolean {
  if (/\bnon[- ]?veg\b/i.test(groupName)) return true;
  return MEAT.test(name);
}

/** Items a board lists: in stock, with a name. */
export function inStock(group: MenuGroup): MenuItem[] {
  return (Array.isArray(group.items) ? group.items : []).filter((i) => !!i && typeof i.name === 'string' && i.name.trim() !== '' && i.soldOut !== true);
}

/** How many spots (TV pairs) a group needs. */
export function partsFor(count: number): number {
  return Math.max(1, Math.ceil(count / (MAX_ROWS_PER_SIDE * 2)));
}

/** Splits `items` evenly into `n` pieces, keeping their order (19 into 2 -> 10, 9). */
export function splitEven<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  let at = 0;
  for (let k = 0; k < n; k++) {
    const size = Math.ceil((items.length - at) / (n - k));
    out.push(items.slice(at, at + size));
    at += size;
  }
  return out;
}

/** The two TVs of part `part` (0-based) of a board of `group`, made of `parts` parts in all. */
export function boardSides(group: MenuGroup, part: number, parts: number): { left: BoardSide; right: BoardSide } {
  const items = inStock(group);
  const piece = splitEven(items, Math.max(1, parts))[Math.min(part, Math.max(1, parts) - 1)] ?? [];
  const [l, r] = splitEven(piece, 2);
  const anyMeat = items.some((i) => isNonVeg(i.name, group.name));
  const marks = anyMeat && !NO_MARKS.test(group.name);
  const row = (i: MenuItem): BoardRow => ({ id: i.id, name: cleanName(i.name), price: priceText(i.price), nonVeg: marks ? isNonVeg(i.name, group.name) : null });
  const side = (list: MenuItem[]): BoardSide => ({ rows: list.map(row), photoIds: list.filter((i) => !!i.image).slice(0, 2).map((i) => i.id) });
  return { left: side(l), right: side(r) };
}

/** What a board shows, as one string: when it differs from the one saved on the picture, the board is out of date. */
export function menuKey(group: MenuGroup): string {
  return inStock(group)
    .map((i) => `${i.id}|${i.name}|${i.price ?? ''}|${i.image ? 1 : 0}`)
    .join('\n');
}

/** Font size and row height for `n` rows in `height` px: as big as fits, never more than `max`. */
export function rowSize(n: number, height: number, max = 52): { row: number; font: number } {
  const row = Math.min(Math.round(max * 1.62), Math.floor(height / Math.max(1, n)));
  return { row, font: Math.max(30, Math.min(max, Math.round(row * 0.6))) };
}

/** The TV pair a page's poster goes on: TV 1 / TV 2, or TV 3 / TV 4. */
export function pairFor(tv: string): { left: 'tv1' | 'tv3'; right: 'tv2' | 'tv4' } {
  return tv === 'tv3' || tv === 'tv4' ? { left: 'tv3', right: 'tv4' } : { left: 'tv1', right: 'tv2' };
}

/** Finds a dish by id across the menu. */
export function findItem(menu: ToastMenu | null | undefined, id: string): (MenuItem & { group: string }) | null {
  for (const g of menu?.groups ?? []) {
    const i = (g.items ?? []).find((x) => x.id === id);
    if (i) return { ...i, group: g.name };
  }
  return null;
}

/** Menu search for the dish picker: every word must match, in stock first. */
export function searchMenu(menu: ToastMenu | null | undefined, q: string, limit = 30): (MenuItem & { group: string })[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const all = (menu?.groups ?? []).flatMap((g) => (g.items ?? []).map((i) => ({ ...i, group: g.name })));
  const hits = all.filter((i) => words.every((w) => i.name.toLowerCase().includes(w)));
  return hits.sort((a, b) => Number(!!a.soldOut) - Number(!!b.soldOut)).slice(0, limit);
}
