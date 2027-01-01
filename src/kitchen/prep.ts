// Kitchen "Prep": one day's open catering orders, added up by dish and unit. Pure helpers: no React, no store.
//
// Every item with an amount is added up with the others of the same dish, however it was written: picked
// from the menu, typed in, spelled another way ("Raitha") or added automatically. One with no amount stays
// with its dish, marked to check; when it has no dish to go with, it is listed as written.
import type { CateringOrder, OrderLine } from '@shared/data';
import { byDueAsc, dayStart, timeLabel } from '../manager/catering/orders';
import { sideName } from '../manager/catering/extras';
import { UNITS, dishById, dishKey, dishLabel, lineQty, lineText, norm, normalizeUnit, orderLines, qtyText, sameDish, type Dish } from '../manager/catering/lines';

type Order = CateringOrder;

/** One order's part of a dish: "5:30 PM Priya Sharma: 2 Full trays (extra spicy)". */
export interface PrepFrom {
  text: string;
  /** The order's line was read by a guess and nobody has checked it yet, or has no amount: look at the order. */
  check: boolean;
}

export interface PrepDish {
  /** Stable key: the dish name, simplified. */
  key: string;
  name: string;
  /** "4 Full trays", "1 Half tray", "40 pieces": one entry per unit, Full tray first. */
  totals: string[];
  /** Who ordered it, one entry per order, earliest first. */
  from: PrepFrom[];
  /** true when any part of the total is a guess. */
  check: boolean;
}

export interface PrepOther {
  text: string;
  customer: string;
}

export interface PrepNote {
  customer: string;
  text: string;
}

export interface PrepDay {
  orders: number;
  dishes: PrepDish[];
  others: PrepOther[];
  /** The orders' own notes ("Less spicy"), so they aren't missed when dishes are added together. */
  notes: PrepNote[];
}

const who = (o: Order) => `${timeLabel(o.dueAt)} ${(o.customerName ?? '').trim() || 'No name'}`;
const unitRank = (unit: string) => {
  const i = UNITS.findIndex((u) => u.label === unit);
  return i < 0 ? UNITS.length : i;
};

/** Open orders due on the day starting at `day` (local midnight), added up. `dishes` (the menu) gives
 *  dish names and order, and lets an order saved as plain text still match its dishes. */
export function prepFor(orders: Order[], day: number, dishes: Dish[] = []): PrepDay {
  const end = dayStart(day, 1);
  const todays = orders.filter((o) => o.status === 'open' && o.dueAt >= day && o.dueAt < end).sort(byDueAsc);
  type Acc = { name: string; rank: number; units: Map<string, number>; from: Map<string, { who: string; parts: string[]; notes: string[]; check: boolean }> };
  const byDish = new Map<string, Acc>();
  const others: PrepOther[] = [];
  const notes: PrepNote[] = [];
  const entries: { o: Order; orderKey: string; l: OrderLine; menuDish: Dish | null; side: string | null; name: string; key: string; qty: number | null }[] = [];
  /** Dishes that have a place in the totals: on the menu, a side, or written with an amount at least once. */
  const known = new Set<string>();
  todays.forEach((o, i) => {
    const orderKey = (o as { id?: string }).id ?? String(i);
    if (typeof o.notes === 'string' && o.notes.trim()) notes.push({ customer: who(o), text: o.notes.trim() });
    for (const l of orderLines(o, dishes)) {
      if (!l.name.trim()) {
        const text = lineText(l);
        if (text) others.push({ text, customer: who(o) });
        continue;
      }
      // The menu's name, so a line renamed on one order (or a dish re-added in Toast with a new id) still adds up.
      const menuDish = dishById(l.dishId, dishes) ?? sameDish(l.name, dishes);
      const side = sideName(menuDish?.name ?? l.name);
      const name = side ?? dishLabel(menuDish?.name ?? l.name);
      const key = side || menuDish ? norm(name) : dishKey(name) || norm(name) || name;
      entries.push({ o, orderKey, l, menuDish, side, name, key, qty: lineQty(l) });
      if (lineQty(l) !== null || l.dishId || l.extra || menuDish || side) known.add(key);
    }
  });
  for (const { o, orderKey, l, menuDish, side, name, key, qty } of entries) {
    if (!known.has(key)) {
      others.push({ text: lineText(l), customer: who(o) });
      continue;
    }
    // Extras (raita, chutneys) after the dishes.
    const rank = menuDish ? dishes.indexOf(menuDish) : dishes.length + (l.extra || side ? 1 : 0);
    const d: Acc = byDish.get(key) ?? { name, rank, units: new Map(), from: new Map() };
    byDish.set(key, d);
    d.rank = Math.min(d.rank, rank);
    const unit = normalizeUnit(l.unit).unit;
    if (qty !== null) d.units.set(unit, (d.units.get(unit) ?? 0) + qty);
    const f = d.from.get(orderKey) ?? { who: who(o), parts: [], notes: [], check: false };
    d.from.set(orderKey, f);
    f.parts.push(qty === null ? l.text?.trim() || 'no amount' : qtyText({ qty, unit }));
    if (l.note.trim()) f.notes.push(l.note.trim());
    if (l.check || qty === null) f.check = true;
  }
  const dishList = [...byDish.entries()].map(([key, d]) => {
    const from = [...d.from.values()].map((f) => ({ text: `${f.who}: ${f.parts.join(', ')}${f.notes.length ? ` (${f.notes.join(', ')})` : ''}`, check: f.check }));
    return {
      key,
      rank: d.rank,
      name: d.name,
      totals: [...d.units.entries()].sort((a, b) => unitRank(a[0]) - unitRank(b[0]) || a[0].localeCompare(b[0])).map(([unit, qty]) => qtyText({ qty: Math.round(qty * 100) / 100, unit })),
      from,
      check: from.some((f) => f.check),
    };
  });
  dishList.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return { orders: todays.length, dishes: dishList.map(({ rank: _rank, ...d }) => d), others, notes };
}
