// Poster maker: turns a special or a menu board into the two TV pictures, saves them, and makes boards again
// when the Toast menu changes.
import { store, type Picture, type PosterInfo, type ScreenId, type Slot, type ToastMenu, type WithId } from '@shared/data';
import { boardSides, cleanName, inStock, menuKey, type MenuGroup } from './logic';
import { drawBoard, drawSpecialLeft, drawSpecialRight, loadFonts, loadImage, paintCanvas, toJpeg, type Img, type SpecialData } from './render';

const photos = new Map<string, Promise<Img | null>>();

/** A Toast dish's photo, ready to draw (asked once per dish while the app is open). null: none. */
export function menuPhoto(itemId: string): Promise<Img | null> {
  let hit = photos.get(itemId);
  if (!hit) {
    hit = store
      .menuPhoto(itemId)
      .then((b) => (b ? loadImage(b) : null))
      .catch(() => null);
    photos.set(itemId, hit);
    // A miss is asked again next time (the internet may be back).
    hit.then((img) => img ?? photos.delete(itemId));
  }
  return hit;
}

export interface Pair {
  left: HTMLCanvasElement;
  right: HTMLCanvasElement;
  info: { left: PosterInfo; right: PosterInfo };
}

/** The two TV pictures of a special poster. */
export async function specialPair(d: SpecialData, into?: { left?: HTMLCanvasElement; right?: HTMLCanvasElement }): Promise<Pair> {
  await loadFonts();
  return {
    left: paintCanvas((c) => drawSpecialLeft(c, d), into?.left),
    right: paintCanvas((c) => drawSpecialRight(c, d), into?.right),
    info: { left: { kind: 'special', side: 'left' }, right: { kind: 'special', side: 'right' } },
  };
}

export interface BoardOptions {
  title: string;
  note: string;
  part: number;
  parts: number;
}

/** The two TV pictures of one part of a menu board of `group`. */
export async function boardPair(group: MenuGroup, o: BoardOptions, into?: { left?: HTMLCanvasElement; right?: HTMLCanvasElement }): Promise<Pair> {
  await loadFonts();
  const { left, right } = boardSides(group, o.part, o.parts);
  const names = new Map(inStock(group).map((i) => [i.id, cleanName(i.name)]));
  const [lp, rp] = await Promise.all([Promise.all(left.photoIds.map(menuPhoto)), Promise.all(right.photoIds.map(menuPhoto))]);
  const rowsMax = Math.max(left.rows.length, right.rows.length);
  const key = menuKey(group);
  const info = (side: 'left' | 'right'): PosterInfo => ({ kind: 'board', side, groupId: group.id, part: o.part, parts: o.parts, title: o.title, note: o.note, menuKey: key });
  return {
    left: paintCanvas((c) => drawBoard(c, 'left', { title: o.title, note: o.note, side: left, photos: lp, photoNames: left.photoIds.map((id) => names.get(id) ?? ''), rowsMax }), into?.left),
    right: paintCanvas((c) => drawBoard(c, 'right', { title: o.title, note: o.note, side: right, photos: rp, photoNames: right.photoIds.map((id) => names.get(id) ?? ''), rowsMax }), into?.right),
    info: { left: info('left'), right: info('right') },
  };
}

/** Saves both pictures (each marked with what it was made from) and returns their ids. */
export async function savePair(pair: Pair, name: string): Promise<{ left: string; right: string }> {
  const [lb, rb] = await Promise.all([toJpeg(pair.left), toJpeg(pair.right)]);
  const l = await store.uploadPicture(lb, `${name} (left)`);
  const r = await store.uploadPicture(rb, `${name} (right)`);
  await Promise.all([store.updateDoc('pictures', l.id, { poster: pair.info.left }), store.updateDoc('pictures', r.id, { poster: pair.info.right })]);
  return { left: l.id, right: r.id };
}

/** A board spot whose menu changed since it was made. */
export interface StaleBoard {
  slot: WithId<Slot>;
  group: MenuGroup;
  info: PosterInfo;
}

/** Board spots that no longer match the menu: a price, a name, a photo or a sold-out dish changed. A board whose
 *  group left the menu stays as it is. */
export function staleBoards(slots: readonly WithId<Slot>[], pictures: readonly WithId<Picture>[], menu: ToastMenu | null | undefined): StaleBoard[] {
  if (!menu?.groups?.length) return [];
  const byId = new Map(pictures.map((p) => [p.id, p]));
  const out: StaleBoard[] = [];
  for (const slot of slots) {
    const info = Object.values(slot.pictures ?? {})
      .map((id) => (id ? byId.get(id)?.poster : null))
      .find((p) => p?.kind === 'board' && p.groupId);
    if (!info) continue;
    const group = menu.groups.find((g) => g.id === info.groupId);
    if (!group || !inStock(group).length) continue;
    if (menuKey(group) !== info.menuKey) out.push({ slot, group, info });
  }
  return out;
}

/** Makes one out-of-date board spot again from the menu as it is now. Returns the picture ids it replaced. */
export async function remakeBoard(b: StaleBoard, pictures: readonly WithId<Picture>[]): Promise<string[]> {
  const pair = await boardPair(b.group, { title: b.info.title ?? b.group.name, note: b.info.note ?? '', part: b.info.part ?? 0, parts: b.info.parts ?? 1 });
  const ids = await savePair(pair, b.info.title ?? b.group.name);
  const byId = new Map(pictures.map((p) => [p.id, p]));
  const next: Partial<Record<ScreenId, string>> = { ...b.slot.pictures };
  const old: string[] = [];
  for (const [tv, id] of Object.entries(b.slot.pictures) as [ScreenId, string][]) {
    const side = byId.get(id)?.poster?.side;
    if (byId.get(id)?.poster?.kind !== 'board' || !side) continue;
    next[tv] = side === 'left' ? ids.left : ids.right;
    old.push(id);
  }
  // The slot may have been removed meanwhile: then the new pictures just stay unused.
  const cur = await store.getDoc('slots', b.slot.id);
  if (!cur) return [];
  const { id: _id, ...rest } = cur;
  await store.setDoc('slots', b.slot.id, { ...rest, id: b.slot.id, pictures: next });
  return old;
}
