import { describe, expect, it } from 'vitest';
import type { Picture, PosterInfo, Slot, WithId } from '@shared/data';
import { boardStatus, findBoards, undoable, UNDO_MS } from './boards';
import { autoLayout, menuKey, structureKey, type MenuGroup } from './logic';

const group = (items: [string, string, number, boolean?][]): MenuGroup => ({ id: 'biryani', name: 'Biryani', items: items.map(([id, name, price, soldOut]) => ({ id, name, price, soldOut })) });
const base = group([['a', 'Veg Biryani', 13], ['b', 'Goat Biryani', 18]]);
const info = (side: 'left' | 'right', extra: Partial<PosterInfo> = {}): PosterInfo => ({
  kind: 'board', side, groupId: 'biryani', title: 'Biryanis', part: 0, parts: 1, boardId: 'B1',
  layout: autoLayout(base), menuKey: menuKey(base), structure: structureKey(base), madeAt: 1000, ...extra,
});
const pic = (id: string, poster: PosterInfo | null): WithId<Picture> => ({ id, name: id, width: 1920, height: 1080, createdAt: 0, poster });
const slot = (id: string, pictures: Slot['pictures'], order = 1): WithId<Slot> => ({ id, order, seconds: 15, transition: 'fade', pictures });

describe('menu boards', () => {
  const pics = [pic('l', info('left')), pic('r', info('right')), pic('x', null)];
  const slots = [slot('s1', { tv1: 'l', tv2: 'r' }), slot('s2', { tv1: 'x' }, 2)];

  it('finds a board and its spot, and leaves other pictures alone', () => {
    const boards = findBoards(slots, pics, { groups: [base] });
    expect(boards).toHaveLength(1);
    expect(boards[0].id).toBe('B1');
    expect(Object.keys(boards[0].spots[0].pics)).toEqual(['tv1', 'tv2']);
    expect(boardStatus(boards[0])).toBe('ok');
  });

  it('redraws quietly for prices and stock, lays out again for new or removed dishes', () => {
    const status = (g: MenuGroup) => boardStatus(findBoards(slots, pics, { groups: [g] })[0]);
    expect(status(group([['a', 'Veg Biryani', 14], ['b', 'Goat Biryani', 18]]))).toBe('redraw');
    expect(status(group([['a', 'Veg Biryani', 13], ['b', 'Goat Biryani', 18, true]]))).toBe('redraw');
    expect(status(group([['a', 'Veg Biryani', 13], ['b', 'Goat Biryani', 18], ['c', 'Egg Biryani', 15]]))).toBe('relayout');
    expect(status(group([['a', 'Veg Biryani', 13]]))).toBe('relayout');
    expect(status({ id: 'other', name: 'x', items: [] })).toBe('gone');
  });

  it('waits after Undo or a failed try until the menu changes again', () => {
    const next = group([['a', 'Veg Biryani', 13], ['b', 'Goat Biryani', 18], ['c', 'Egg Biryani', 15]]);
    const held = [pic('l', info('left', { hold: menuKey(next) })), pic('r', info('right', { hold: menuKey(next) }))];
    expect(boardStatus(findBoards(slots, held, { groups: [next] })[0])).toBe('held');
    const failed = [pic('l', info('left', { failedKey: menuKey(next) })), pic('r', info('right', { failedKey: menuKey(next) }))];
    expect(boardStatus(findBoards(slots, failed, { groups: [next] })[0])).toBe('failed');
  });

  it('treats a board made before layouts were kept as a quiet redraw', () => {
    const old = [pic('l', { kind: 'board', side: 'left', groupId: 'biryani', title: 'Biryanis', part: 0, parts: 1, menuKey: 'x' }), pic('r', { kind: 'board', side: 'right', groupId: 'biryani', title: 'Biryanis', part: 0, parts: 1, menuKey: 'x' })];
    const b = findBoards(slots, old, { groups: [base] });
    expect(b).toHaveLength(1);
    expect(boardStatus(b[0])).toBe('redraw');
  });

  it('offers Undo for 2 days after a board changed by itself', () => {
    const auto = [pic('l', info('left', { auto: true, replaced: 'old-l', madeAt: 1000 })), pic('r', info('right', { auto: true, replaced: 'old-r', madeAt: 1000 }))];
    const b = findBoards(slots, auto, { groups: [base] })[0];
    expect(undoable(b, 2000)).toBe(true);
    expect(undoable(b, 1000 + UNDO_MS)).toBe(false);
    expect(undoable(findBoards(slots, pics, { groups: [base] })[0], 2000)).toBe(false);
  });
});
