// Poster maker: turns a special or a menu board into the two TV pictures, saves them, and makes boards again
// when the Toast menu changes.
import { store, type BoardLayout, type PosterInfo } from '@shared/data';
import { boardItems, boardSides, cleanName, menuKey, structureKey, type MenuGroup } from './logic';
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
  layout: BoardLayout;
  /** Shared by every picture of the board; made once, kept when the board is made again. */
  boardId: string;
}

/** The two TV pictures of one part of a menu board of `group`. */
export async function boardPair(group: MenuGroup, o: BoardOptions, into?: { left?: HTMLCanvasElement; right?: HTMLCanvasElement }): Promise<Pair> {
  await loadFonts();
  const { left, right } = boardSides(group, o.layout, o.part);
  const names = (ids: string[]) => ids.map((id) => o.layout.names?.[id] || cleanName(boardItems(group).find((i) => i.id === id)?.name ?? ''));
  const [lp, rp] = await Promise.all([Promise.all(left.photoIds.map(menuPhoto)), Promise.all(right.photoIds.map(menuPhoto))]);
  const rowsMax = Math.max(left.rows.length, right.rows.length);
  const info = (side: 'left' | 'right'): PosterInfo => ({
    kind: 'board',
    side,
    groupId: group.id,
    part: o.part,
    parts: o.layout.parts.length,
    title: o.title,
    note: o.note,
    menuKey: menuKey(group),
    boardId: o.boardId,
    layout: o.layout,
    structure: structureKey(group),
    madeAt: store.now(),
  });
  return {
    left: paintCanvas((c) => drawBoard(c, 'left', { title: o.title, note: o.note, side: left, photos: lp, photoNames: names(left.photoIds), rowsMax }), into?.left),
    right: paintCanvas((c) => drawBoard(c, 'right', { title: o.title, note: o.note, side: right, photos: rp, photoNames: names(right.photoIds), rowsMax }), into?.right),
    info: { left: info('left'), right: info('right') },
  };
}

/** Saves both pictures (each marked with what it was made from, plus `extra`) and returns their ids. */
export async function savePair(pair: Pair, name: string, extra?: { left?: Partial<PosterInfo>; right?: Partial<PosterInfo> }): Promise<{ left: string; right: string }> {
  const [lb, rb] = await Promise.all([toJpeg(pair.left), toJpeg(pair.right)]);
  const l = await store.uploadPicture(lb, `${name} (left)`);
  const r = await store.uploadPicture(rb, `${name} (right)`);
  await Promise.all([
    store.updateDoc('pictures', l.id, { poster: { ...pair.info.left, ...extra?.left } }),
    store.updateDoc('pictures', r.id, { poster: { ...pair.info.right, ...extra?.right } }),
  ]);
  return { left: l.id, right: r.id };
}
