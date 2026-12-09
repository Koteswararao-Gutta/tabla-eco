// Menu boards that keep up with the Toast menu by themselves.
//  - Prices, stock or photos changed: drawn again with the same layout, swapped in quietly.
//  - Dishes added, removed or renamed: Claude lays the board out again, Claude looks at the drawn pictures, and
//    the board goes live; the manager phones get an alert, and Screens shows Undo for 2 days.
//  - If the new board doesn't pass the look check, the old one stays and the phones are told.
// The kitchen tablet runs this (it reads the Toast menu every hour); the manager can also tap Update in Screens.
import { newId, store, type BoardLayout, type Picture, type PosterInfo, type ScreenId, type Slot, type ToastMenu, type WithId } from '@shared/data';
import { deletePictureIfUnused } from '../parts';
import { autoLayout, boardItems, menuKey, partsFor, structureKey, type MenuGroup } from './logic';
import { boardPair, savePair, type Pair } from './make';

type S = WithId<Slot>;
type P = WithId<Picture>;

/** How long Undo stays on offer, and how long a replaced board is kept for it. */
export const UNDO_MS = 2 * 24 * 60 * 60_000;

/** One spot (slot) of a board: which part it shows and its board pictures by TV. */
export interface Spot {
  slot: S;
  part: number;
  pics: Partial<Record<ScreenId, P>>;
}

export interface Board {
  /** boardId, or a made-up key for boards made before automatic updates. */
  id: string;
  info: PosterInfo;
  group: MenuGroup | null;
  spots: Spot[];
}

/** 'ok': up to date. 'redraw': prices, stock or photos changed. 'relayout': dishes added, removed or renamed.
 *  'held': Undo was tapped for this menu. 'failed': updating by itself failed for this menu. 'gone': its menu group
 *  is no longer on Toast (left as it is). */
export type BoardStatus = 'ok' | 'redraw' | 'relayout' | 'held' | 'failed' | 'gone';

const pairSide = (tv: string) => (tv === 'tv3' || tv === 'tv4' ? 'b' : 'a');

/** The boards shown on the TVs now, each with its spots in part order. */
export function findBoards(slots: readonly S[], pictures: readonly P[], menu: ToastMenu | null | undefined): Board[] {
  const byId = new Map(pictures.map((p) => [p.id, p]));
  const boards = new Map<string, Board>();
  for (const slot of slots) {
    const pics: Partial<Record<ScreenId, P>> = {};
    let info: PosterInfo | null = null;
    let tvKey = '';
    for (const [tv, id] of Object.entries(slot.pictures ?? {}) as [ScreenId, string][]) {
      const pic = id ? byId.get(id) : undefined;
      if (pic?.poster?.kind !== 'board' || !pic.poster.groupId) continue;
      pics[tv] = pic;
      info ??= pic.poster;
      tvKey ||= tv;
    }
    if (!info) continue;
    const id = info.boardId ?? `old:${info.groupId}|${info.title ?? ''}|${info.parts ?? 1}|${pairSide(tvKey)}`;
    const group = menu?.groups?.find((g) => g.id === info!.groupId) ?? null;
    const b = boards.get(id) ?? { id, info, group, spots: [] };
    b.spots.push({ slot, part: info.part ?? 0, pics });
    // The info of the newest picture wins (a half-finished update leaves older ones behind).
    if ((info.madeAt ?? 0) > (b.info.madeAt ?? 0)) b.info = info;
    boards.set(id, b);
  }
  for (const b of boards.values()) b.spots.sort((x, y) => x.part - y.part || x.slot.order - y.slot.order);
  return [...boards.values()];
}

export function boardStatus(b: Board): BoardStatus {
  if (!b.group || !boardItems(b.group).length) return 'gone';
  const key = menuKey(b.group);
  if (key === b.info.menuKey) return 'ok';
  if (b.info.hold === key) return 'held';
  if (b.info.failedKey === key) return 'failed';
  if (!b.info.layout || structureKey(b.group) === b.info.structure) return 'redraw';
  return 'relayout';
}

/** A layout fits a board when it has at least as many parts as the board has spots and holds every dish. */
function fits(layout: BoardLayout, group: MenuGroup, spots: number): string | null {
  if (layout.parts.length < spots) return `Use ${spots} parts, as before.`;
  const ids = new Set(layout.parts.flatMap((p) => [...p.left, ...p.right]));
  const missing = boardItems(group).filter((i) => !ids.has(i.id));
  return missing.length ? `These dishes are missing: ${missing.map((i) => i.id).join(', ')}.` : null;
}

/** The drawn TV picture, small, as JPEG base64 for the look check. */
function small(canvas: HTMLCanvasElement): string {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  c.getContext('2d')?.drawImage(canvas, 0, 0, 1280, 720);
  return c.toDataURL('image/jpeg', 0.8).split(',')[1] ?? '';
}

async function drawAll(b: Board, layout: BoardLayout, boardId: string): Promise<Pair[]> {
  const out: Pair[] = [];
  for (let part = 0; part < layout.parts.length; part++) {
    out.push(await boardPair(b.group!, { title: b.info.title ?? b.group!.name, note: b.info.note ?? '', part, layout, boardId }));
  }
  return out;
}

/** Plans, draws and checks a board laid out again. Throws with the reason when it doesn't pass. */
async function relayout(b: Board, boardId: string): Promise<{ layout: BoardLayout; pairs: Pair[] }> {
  const group = b.group!;
  const title = b.info.title ?? group.name;
  const items = boardItems(group).map((i) => ({ id: i.id, name: i.name, price: i.price ?? null, soldOut: i.soldOut === true, hasPhoto: !!i.image }));
  let feedback = '';
  for (let tries = 0; tries < 2; tries++) {
    const asked = await store.boardLayout({ title, note: b.info.note ?? '', items, previous: b.info.layout ?? null, parts: b.spots.length, ...(feedback ? { feedback } : {}) });
    const layout = asked ?? autoLayout(group, Math.max(b.spots.length, partsFor(items.length)));
    const wrong = fits(layout, group, b.spots.length);
    if (wrong) {
      feedback = wrong;
      continue;
    }
    const pairs = await drawAll(b, layout, boardId);
    const problems: string[] = [];
    for (const [k, p] of pairs.entries()) {
      const res = await store.boardCheck({ title: pairs.length > 1 ? `${title} (${k + 1} of ${pairs.length})` : title, left: small(p.left), right: small(p.right) });
      if (!res.ok) problems.push(res.problems || 'It did not look right.');
    }
    if (!problems.length) return { layout, pairs };
    feedback = problems.join(' ');
  }
  throw new Error(`The new board did not look right: ${feedback}`);
}

const samePics = (a: Slot['pictures'] | undefined, b: Slot['pictures']) => {
  const ka = Object.keys(a ?? {}).filter((k) => (a as Record<string, string>)[k]);
  const kb = Object.keys(b).filter((k) => (b as Record<string, string>)[k]);
  return ka.length === kb.length && ka.every((k) => (a as Record<string, string>)[k] === (b as Record<string, string>)[k]);
};

/** Puts the new pictures in place of the board's old ones; a part with no spot yet gets a new spot after the
 *  last one. Returns false (and puts nothing in) if another phone changed the board meanwhile. */
async function swapIn(b: Board, pairs: Pair[], extra: (side: 'left' | 'right', old: P | undefined) => Partial<PosterInfo>, allSlots: readonly S[]): Promise<boolean> {
  const title = b.info.title ?? b.group?.name ?? 'Menu board';
  for (const [part, pair] of pairs.entries()) {
    const spot = b.spots.find((s) => s.part === part) ?? (part < b.spots.length ? b.spots[part] : undefined);
    const oldOf = (side: 'left' | 'right') => Object.values(spot?.pics ?? {}).find((p) => p?.poster?.side === side);
    const ids = await savePair(pair, title, { left: extra('left', oldOf('left')), right: extra('right', oldOf('right')) });
    if (spot) {
      const next: Partial<Record<ScreenId, string>> = { ...spot.slot.pictures };
      for (const [tv, pic] of Object.entries(spot.pics) as [ScreenId, P][]) next[tv] = pic.poster?.side === 'right' ? ids.right : ids.left;
      const done = await store.updateIf('slots', spot.slot.id, (cur) => !!cur && samePics(cur.pictures, spot.slot.pictures), { pictures: next });
      if (!done) {
        await Promise.all([store.deletePicture(ids.left), store.deletePicture(ids.right)]);
        return false;
      }
    } else {
      // A longer list than before: a new spot right after the board's last one, timed like it.
      const last = b.spots[b.spots.length - 1].slot;
      const sorted = [...allSlots].sort((x, y) => x.order - y.order);
      const after = sorted.find((s) => s.order > last.order);
      const tvs = Object.keys(b.spots[b.spots.length - 1].pics) as ScreenId[];
      const leftTv = tvs.find((tv) => b.spots[b.spots.length - 1].pics[tv]?.poster?.side === 'left') ?? 'tv1';
      const rightTv = tvs.find((tv) => b.spots[b.spots.length - 1].pics[tv]?.poster?.side === 'right') ?? 'tv2';
      const id = newId();
      await store.setDoc('slots', id, {
        id,
        order: after ? (last.order + after.order) / 2 : last.order + 1,
        seconds: last.seconds,
        transition: last.transition,
        kind: last.kind ?? 'menu',
        endsAt: last.endsAt ?? null,
        pictures: { [leftTv]: ids.left, [rightTv]: ids.right },
      });
    }
  }
  return true;
}

export type UpdateResult = 'updated' | 'redrawn' | 'skipped' | 'failed';

/**
 * Brings one board up to date with the menu. `manual`: the manager tapped Update in Screens, so a board whose
 * dishes changed gets the app's own plain layout at once (no AI, no alert) and Undo isn't needed.
 */
export async function updateBoard(b: Board, allSlots: readonly S[], { manual = false } = {}): Promise<UpdateResult> {
  const status = boardStatus(b);
  if (status === 'ok' || status === 'gone' || (!manual && (status === 'held' || status === 'failed'))) return 'skipped';
  const group = b.group!;
  const boardId = b.info.boardId ?? newId();
  const title = b.info.title ?? group.name;
  if (status === 'redraw' || manual) {
    // Same dishes: the same layout. Otherwise (a tap on Update, or a board from before layouts were kept) the plain one.
    const layout = status === 'redraw' && b.info.layout ? b.info.layout : autoLayout(group, Math.max(b.spots.length, partsFor(boardItems(group).length)));
    const pairs = await drawAll(b, layout, boardId);
    const old = b.spots.flatMap((s) => Object.values(s.pics).map((p) => p!.id));
    if (!(await swapIn(b, pairs, () => ({}), allSlots))) return 'skipped';
    const after = (await Promise.all(allSlots.map((s) => store.getDoc('slots', s.id)))).filter((s): s is S => !!s);
    for (const id of new Set(old)) await deletePictureIfUnused(id, after);
    return 'redrawn';
  }
  // Dishes added, removed or renamed: Claude lays it out and checks it.
  let made: { layout: BoardLayout; pairs: Pair[] };
  try {
    made = await relayout(b, boardId);
  } catch (e) {
    console.warn('board not updated', e);
    const key = menuKey(group);
    for (const s of b.spots) for (const p of Object.values(s.pics)) if (p?.poster) await store.updateDoc('pictures', p.id, { poster: { ...p.poster, failedKey: key } });
    await store.boardAlert({ title, what: 'failed' });
    return 'failed';
  }
  const now = store.now();
  const ok = await swapIn(b, made.pairs, (_side, old) => ({ auto: true, replaced: old?.id ?? null, madeAt: now }), allSlots);
  if (!ok) return 'skipped';
  await store.boardAlert({ title, what: 'updated' });
  return 'updated';
}

/** Boards changed by themselves in the last 2 days, which can be undone. */
export function undoable(b: Board, now: number): boolean {
  return b.spots.some((s) => Object.values(s.pics).some((p) => p?.poster?.auto && p.poster.replaced !== undefined && now - (p.poster.madeAt ?? 0) < UNDO_MS));
}

/** Puts back the board as it was before it changed by itself. It then stays like that until the menu changes again. */
export async function undoBoard(b: Board, pictures: readonly P[]): Promise<void> {
  const byId = new Map(pictures.map((p) => [p.id, p]));
  const key = b.group ? menuKey(b.group) : null;
  for (const s of b.spots) {
    const autos = Object.entries(s.pics) as [ScreenId, P][];
    if (!autos.some(([, p]) => p.poster?.auto)) continue;
    if (autos.every(([, p]) => p.poster?.auto && p.poster.replaced === null)) {
      // A spot the update added: it goes again.
      await store.deleteDoc('slots', s.slot.id);
      continue;
    }
    const next: Partial<Record<ScreenId, string>> = { ...s.slot.pictures };
    for (const [tv, p] of autos) {
      const back = p.poster?.replaced ? byId.get(p.poster.replaced) : undefined;
      if (!back) continue;
      next[tv] = back.id;
      if (back.poster) await store.updateDoc('pictures', back.id, { poster: { ...back.poster, hold: key } });
    }
    await store.updateIf('slots', s.slot.id, (cur) => !!cur && samePics(cur.pictures, s.slot.pictures), { pictures: next });
  }
}

/** Deletes board pictures nothing shows any more, except old ones kept for Undo and brand-new ones (a board being
 *  saved right now). Never throws. */
export async function cleanUpBoards(slots: readonly S[], pictures: readonly P[], now: number): Promise<void> {
  const shown = new Set(slots.flatMap((s) => Object.values(s.pictures ?? {})));
  const keep = new Set(
    pictures.filter((p) => shown.has(p.id) && p.poster?.auto && p.poster.replaced && now - (p.poster.madeAt ?? 0) < UNDO_MS).map((p) => p.poster!.replaced!),
  );
  for (const p of pictures) {
    if (p.poster?.kind !== 'board' || shown.has(p.id) || keep.has(p.id)) continue;
    if (now - (p.poster.madeAt ?? p.createdAt ?? now) < 60 * 60_000) continue;
    await deletePictureIfUnused(p.id, slots);
  }
}
