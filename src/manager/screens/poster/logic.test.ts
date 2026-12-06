import { describe, expect, it } from 'vitest';
import { autoLayout, boardSides, cleanName, isNonVeg, menuKey, pairFor, partsFor, priceText, rowSize, searchMenu, splitEven, structureKey, type MenuGroup } from './logic';

const group = (name: string, items: [string, number | null, boolean?, string?][]): MenuGroup => ({
  id: name.toLowerCase(),
  name,
  items: items.map(([n, p, soldOut, image], i) => ({ id: `${name}-${i}`, name: n, price: p, soldOut, image: image ?? null })),
});

describe('poster logic', () => {
  it('cleans menu numbers from names', () => {
    expect(cleanName('121. Hyderabadi Veg Dum Biryani')).toBe('Hyderabadi Veg Dum Biryani');
    expect(cleanName('  Chicken  65 ')).toBe('Chicken 65');
    expect(cleanName('5. Gobi 65')).toBe('Gobi 65');
  });

  it('writes prices plainly', () => {
    expect(priceText(18.99)).toBe('$18.99');
    expect(priceText(2.5)).toBe('$2.50');
    expect(priceText(null)).toBe('');
    expect(priceText(0)).toBe('');
  });

  it('marks meat, fish and egg dishes as non-veg', () => {
    expect(isNonVeg('Goat Fry Biryani')).toBe(true);
    expect(isNonVeg('Egg Biryani')).toBe(true);
    expect(isNonVeg('Apollo Fish')).toBe(true);
    expect(isNonVeg('Paneer Biryani')).toBe(false);
    expect(isNonVeg('Eggplant curry')).toBe(false);
    expect(isNonVeg('Anything', 'Non-Veg Appetizers')).toBe(true);
  });

  it('splits evenly, keeping the order', () => {
    expect(splitEven([1, 2, 3, 4, 5], 2)).toEqual([[1, 2, 3], [4, 5]]);
    expect(splitEven([], 2)).toEqual([[], []]);
    expect(splitEven([1, 2, 3, 4, 5, 6, 7], 3).map((p) => p.length)).toEqual([3, 2, 2]);
  });

  it('needs a second spot only past 24 dishes', () => {
    expect(partsFor(1)).toBe(1);
    expect(partsFor(24)).toBe(1);
    expect(partsFor(25)).toBe(2);
  });

  it('splits a board across the two TVs and keeps sold-out dishes greyed in place', () => {
    const g = group('Tabla Biryanis', [
      ['121. Veg Dum Biryani', 13.99, false, 'https://x.test/a.jpg'],
      ['127. Egg Biryani', 15.99],
      ['129. Chicken Dum Biryani', 15.99, true],
      ['135. Goat Fry Biryani', 18.99, false, 'https://x.test/b.jpg'],
      ['137. Fish Biryani', null],
    ]);
    const layout = autoLayout(g);
    const { left, right } = boardSides(g, layout, 0);
    expect(left.rows.map((r) => r.name)).toEqual(['Veg Dum Biryani', 'Egg Biryani', 'Chicken Dum Biryani']);
    expect(left.rows.map((r) => r.soldOut)).toEqual([false, false, true]);
    expect(right.rows.map((r) => r.name)).toEqual(['Goat Fry Biryani', 'Fish Biryani']);
    expect(left.rows.map((r) => r.nonVeg)).toEqual([false, true, true]);
    expect(right.rows[1].price).toBe('');
    expect(left.photoIds).toEqual(['Tabla Biryanis-0']);
    expect(right.photoIds).toEqual(['Tabla Biryanis-3']);
  });

  it('draws from a saved layout: its order and names, without dishes that left the menu', () => {
    const g = group('G', [['A', 1], ['B', 2], ['C', 3]]);
    const layout = { parts: [{ left: ['G-2', 'gone'], right: ['G-0', 'G-1'], photosLeft: [], photosRight: [] }], names: { 'G-2': 'Short C' } };
    const { left, right } = boardSides(g, layout, 0);
    expect(left.rows.map((r) => r.name)).toEqual(['Short C']);
    expect(right.rows.map((r) => r.name)).toEqual(['A', 'B']);
  });

  it('shows no veg marks on drinks or on a group with no meat', () => {
    const d = group('Desserts', [['Gulab Jamun', 4.99], ['Rasmalai', 4.99]]);
    expect(boardSides(d, autoLayout(d), 0).left.rows[0].nonVeg).toBeNull();
    const b = group('Non-Alcoholic Beverages', [['Mango Lassi', 4.99], ['Egg coffee', 4.99]]);
    expect(boardSides(b, autoLayout(b), 0).left.rows[0].nonVeg).toBeNull();
  });

  it('gives each part of a long board its own dishes', () => {
    const g = group('Long', Array.from({ length: 30 }, (_, i) => [`Dish ${i}`, 10] as [string, number]));
    const layout = autoLayout(g);
    expect(layout.parts).toHaveLength(2);
    const a = boardSides(g, layout, 0);
    const b = boardSides(g, layout, 1);
    expect(a.left.rows.length + a.right.rows.length).toBe(15);
    expect(b.left.rows[0].name).toBe('Dish 15');
  });

  it('tells a price or stock change from new, removed or renamed dishes', () => {
    const g = group('G', [['A', 1], ['B', 2]]);
    const key = menuKey(g);
    const shape = structureKey(g);
    expect(menuKey(group('G', [['A', 1], ['B', 2]]))).toBe(key);
    for (const changed of [group('G', [['A', 1], ['B', 3]]), group('G', [['A', 1], ['B', 2, true]])]) {
      expect(menuKey(changed)).not.toBe(key);
      expect(structureKey(changed)).toBe(shape);
    }
    for (const changed of [group('G', [['A', 1], ['C', 2]]), group('G', [['A', 1], ['B', 2], ['D', 4]]), group('G', [['A', 1]])]) {
      expect(menuKey(changed)).not.toBe(key);
      expect(structureKey(changed)).not.toBe(shape);
    }
  });

  it('keeps rows readable from afar', () => {
    expect(rowSize(8, 800).font).toBe(50);
    expect(rowSize(12, 800).font).toBeGreaterThanOrEqual(38);
    expect(rowSize(40, 800).font).toBe(30);
  });

  it('puts posters from TV 3 or TV 4 on that pair', () => {
    expect(pairFor('tv1')).toEqual({ left: 'tv1', right: 'tv2' });
    expect(pairFor('tv4')).toEqual({ left: 'tv3', right: 'tv4' });
  });

  it('finds dishes by every word, in-stock first', () => {
    const menu = { groups: [group('Biryani', [['Goat Fry Biryani', 18.99, true], ['Ulavacharu Goat Biryani', 18.99], ['Chicken Biryani', 15]])] };
    expect(searchMenu(menu, 'goat biryani').map((i) => i.name)).toEqual(['Ulavacharu Goat Biryani', 'Goat Fry Biryani']);
    expect(searchMenu(menu, '')).toHaveLength(3);
  });
});
