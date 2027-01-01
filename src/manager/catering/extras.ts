// Auto extras: the sides that always go with some dishes (raita and salan with every biryani, chutneys
// with samosas, ...), added to the order as their own rows, marked "extra". Pure helpers: no React, no store.
//
// Which dishes get which extras is set in rulesFor below. How much of each is set by the manager under
// ☰ More > Automatic extras (singleton `cateringExtras`); until saved, STARTING_EXTRAS is used.
import type { CateringExtras } from '@shared/data';
import type { LineDraft } from './orders';
import { lineQty } from './lines';
import { parseQty } from './orders';

// ---------- the rules (edit here) ----------

export interface ExtraRule {
  /** Words in a dish name that bring this rule ("biryani" matches "Chicken Dum Biryani"). */
  dishes: string[];
  /** Dishes whose name has any of these words are left out ("Samosa Chaat" has its own chutneys). */
  except?: string[];
  /** The dish name must also have one of these words ("dum" for the dum biryani rule). */
  needs?: string[];
  /** The extras, as they are called in the kitchen. The same name in two rules adds up into one row. */
  extras: string[];
  /** Ounces of each extra per piece of the dish. */
  ozPerPiece?: number;
  /** Ounces of each extra for up to a full tray of the dish: [trays, oz], smallest first. More than a full
   *  tray gets the full-tray amount for each tray. */
  trayTable?: [number, number][];
}

/** Ounces for a 1/4, 1/2, 3/4 and full tray. */
export type TrayAmounts = CateringExtras['biryani'];

/** The amounts the manager can change (everything in CateringExtras but updatedAt). */
export type ExtraAmounts = Omit<CateringExtras, 'updatedAt'>;

/** The owner's amounts. Dec 12, 2026: biryani raita 16 / 24 / 38 oz for a 1/4, 1/2 and 3/4 tray and a
 *  quarter tray (48 oz) for a full tray, and a dum biryani also gets the same amount of salan; samosas 2 oz
 *  of each chutney per 2 Punjabi or mini samosas and per 4 onion samosas. Nov 21, 2026: tikkis 2 oz chilli dip
 *  per 4; dry items 16 / 24 / 38 oz. */
export const STARTING_EXTRAS: ExtraAmounts = {
  biryani: { quarter: 16, half: 24, threeQuarter: 38, full: 48 },
  samosa: 2,
  onionSamosa: 2,
  tikki: 2,
  dry: { quarter: 16, half: 24, full: 38 },
};

/** The most a single amount box takes (4 full trays' worth): stops a typo like 2400 for 24. */
export const MAX_EXTRA_OZ = 768;

const oz = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_EXTRA_OZ ? v : fallback);

/** The saved amounts made safe to use; the starting amounts for anything missing or not a number. */
export function extraAmounts(saved: Partial<CateringExtras> | null | undefined): ExtraAmounts {
  const s = STARTING_EXTRAS;
  if (!saved) return s;
  const trays = (v: Partial<TrayAmounts> | undefined, d: TrayAmounts): TrayAmounts => ({
    quarter: oz(v?.quarter, d.quarter),
    half: oz(v?.half, d.half),
    threeQuarter: oz(v?.threeQuarter, d.threeQuarter),
    full: oz(v?.full, d.full),
  });
  return {
    biryani: trays(saved.biryani, s.biryani),
    samosa: oz(saved.samosa, s.samosa),
    onionSamosa: oz(saved.onionSamosa, s.onionSamosa),
    tikki: oz(saved.tikki, s.tikki),
    dry: { quarter: oz(saved.dry?.quarter, s.dry.quarter), half: oz(saved.dry?.half, s.dry.half), full: oz(saved.dry?.full, s.dry.full) },
  };
}

/** The rules with these amounts. First matching rule wins, so "Chicken 65 Biryani" gets the biryani
 *  extras, not the dry-item dip. */
export function rulesFor(a: ExtraAmounts): ExtraRule[] {
  const table = (t: TrayAmounts): [number, number][] => [[0.25, t.quarter], [0.5, t.half], [0.75, t.threeQuarter], [1, t.full]];
  // Every spelling seen in the catering chats, short forms ("Vij spl chk biry") and typos included: a word
  // that starts with one of these. "Biryani Rice" is the plain rice side: no raita or salan (owner, 2026-12-11).
  const biryani = ['biry', 'biri', 'briy', 'bria', 'bryan', 'byria'];
  return [
    // Dum biryani ("Dum" in the name): raita and the same amount of salan (owner, 2026-12-12). Vijayawada,
    // goat and lamb biryanis are never dum.
    { dishes: biryani, needs: ['dum'], except: ['rice'], extras: ['Raita', 'Salan'], trayTable: table(a.biryani) },
    // Every other biryani: raita only (owner, 2026-12-12).
    { dishes: biryani, except: ['rice'], extras: ['Raita'], trayTable: table(a.biryani) },
    // "Vijayawada Chicken" is the Vijayawada boneless chicken biryani (owner, 2026-11-28), often written
    // without the word biryani ("Vij spl chicken"). Other Vijayawada dishes (a curry or fry) are left out.
    { dishes: ['vij'], except: ['curry', 'fry', 'masala', 'gravy', '65', 'rice'], extras: ['Raita'], trayTable: table(a.biryani) },
    // Samosas (owner, 2026-12-12): the amount is for every 4 onion samosas, and every 2 of any other
    // (Punjabi, mini) samosa.
    { dishes: ['onion samosa'], except: ['chaat'], extras: ['Mint Chutney', 'Tamarind Chutney'], ozPerPiece: a.onionSamosa / 4 },
    { dishes: ['samosa'], except: ['chaat'], extras: ['Mint Chutney', 'Tamarind Chutney'], ozPerPiece: a.samosa / 2 },
    // Tikkis and croquettes: the amount is for every 4. The menu's "Beetroot Mozzarella Cheese Tikki"
    // included; the chaat has its own.
    { dishes: ['beetroot', 'beet tikki', 'croquet'], except: ['chaat'], extras: ['Chilli Dip'], ozPerPiece: a.tikki / 4 },
    // Dry items.
    { dishes: ['65', 'kebab', 'kabab', 'kabob', 'kebob'], extras: ['Mint Chutney'], trayTable: [[0.25, a.dry.quarter], [0.5, a.dry.half], [1, a.dry.full]] },
  ];
}

/** The rules with the starting amounts. */
export const EXTRA_RULES: ExtraRule[] = rulesFor(STARTING_EXTRAS);

/** Roughly how many pieces (samosas, tikkis, kebabs) fill a full tray, to go between pieces and trays. */
export const PIECES_PER_TRAY = 50;

/** The containers an extra goes in, smallest first, with how many ounces each holds. An amount is rounded
 *  up to the first one that fits; above a full tray it is rounded up to quarter trays. */
export const CONTAINERS: { oz: number; qty: number; unit: string }[] = [
  { oz: 8, qty: 8, unit: 'Oz' },
  { oz: 16, qty: 16, unit: 'Oz' },
  { oz: 24, qty: 24, unit: 'Oz' },
  { oz: 38, qty: 38, unit: 'Oz' },
  { oz: 48, qty: 0.25, unit: 'Full tray' },
  { oz: 96, qty: 0.5, unit: 'Full tray' },
  { oz: 144, qty: 0.75, unit: 'Full tray' },
  { oz: 192, qty: 1, unit: 'Full tray' },
];

// ---------- working it out ----------

const QUARTER_TRAY_OZ = 48;

/** The rule for a dish name, or null. */
export function ruleFor(name: string, rules: ExtraRule[] = EXTRA_RULES): ExtraRule | null {
  // The menu's own number in front ("65. Malai Kofta", "121. Hyderabadi Veg Dum Biryani") isn't part of the dish.
  const n = ` ${name.replace(/^\s*\d+\s*[.)]\s*/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  // A number must be the whole word ("65", not "650"); a word may go on ("croquet" finds "Croquettes").
  const has = (w: string) => n.includes(/^\d+$/.test(w) ? ` ${w} ` : ` ${w}`);
  return rules.find((r) => r.dishes.some(has) && (!r.needs || r.needs.some(has)) && !(r.except ?? []).some(has)) ?? null;
}

/** Ounces of each extra for one dish line; null when the amount can't be worked out (no quantity, or a
 *  unit like Servings that doesn't say how much). */
export function extraOz(rule: ExtraRule, written: number | null, unit: string): number | null {
  // "Half tray" with no number is one half tray.
  const qty = lineQty({ qty: written, unit });
  if (qty === null) return null;
  const u = unit.trim().toLowerCase();
  // A part tray with no unit ("1/2") is part of a full tray, as the order shows it.
  const trays = u === 'full tray' || (u === '' && qty < 1) ? qty : u === 'half tray' ? qty / 2 : u === 'pieces' ? qty / PIECES_PER_TRAY : null;
  if (trays === null) return null;
  if (rule.ozPerPiece !== undefined) return trays * PIECES_PER_TRAY * rule.ozPerPiece;
  const t = rule.trayTable ?? [];
  if (!t.length) return null;
  if (trays > 1) return trays * t[t.length - 1][1];
  return (t.find(([upTo]) => trays <= upTo + 1e-9) ?? t[t.length - 1])[1];
}

/** An amount in ounces as the container it goes in: 20 → 24 Oz, 60 → 1/2 Full tray, 250 → 1-1/2 Full trays. */
export function container(oz: number): { qty: number; unit: string } {
  const c = CONTAINERS.find((x) => oz <= x.oz + 1e-9);
  if (c) return { qty: c.qty, unit: c.unit };
  return { qty: Math.ceil(oz / QUARTER_TRAY_OZ - 1e-9) / 4, unit: 'Full tray' };
}

export interface Extra {
  /** The extra's name: also how its row is found again ("Raita"). */
  key: string;
  /** null when no dish line says how much: the row is added with an empty amount to fill in. */
  qty: number | null;
  unit: string;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The sides the rules add, with the other ways staff spell them ("Raitha", "Rayta", "Chili Dip"). */
const SIDES: [RegExp, string][] = [
  [/^ra(?:i|y|yi)t+h?as?$/, 'Raita'],
  [/^sa+la+n$/, 'Salan'],
  [/^mint(?:chutne?y|chatni)$/, 'Mint Chutney'],
  [/^tamarind(?:chutne?y|chatni)$/, 'Tamarind Chutney'],
  [/^chill?[iy]dip$/, 'Chilli Dip'],
];

/** The side a name means, however it was written: "Raita", "Raitha", or the menu's "Extra Raita" /
 *  "172. Extra Salan". null when it isn't one of the sides ("Boondi Raita" is its own dish). */
export function sideName(name: string): string | null {
  const key = plain(name.replace(/^\s*\d+\s*[.)]\s*/, '').replace(/[([][^)\]]*[)\]]/g, ' ')).replace(/^extra/, '');
  return SIDES.find(([re]) => re.test(key))?.[1] ?? null;
}

/** The extras for the order's dish lines, in rule order, each added up over all its dishes. When one of
 *  its dishes has no amount that can be worked out, the extra's amount is left empty to fill in (a part
 *  sum would be too little). An extra that is already ordered as a dish of its own ("Raita", "Extra Raita")
 *  isn't added. */
export function extrasFor(lines: { name: string; qty: number | null; unit: string }[], skipOrdered = true, rules: ExtraRule[] = EXTRA_RULES): Extra[] {
  const total = new Map<string, number | null>();
  const ordered = new Set(skipOrdered ? lines.map((l) => sideName(l.name)) : []);
  for (const l of lines) {
    const rule = l.name.trim() ? ruleFor(l.name, rules) : null;
    if (!rule) continue;
    const oz = extraOz(rule, l.qty, l.unit);
    for (const e of rule.extras) {
      if (ordered.has(e)) continue;
      const had = total.get(e);
      total.set(e, oz === null || had === null ? null : (had ?? 0) + oz);
    }
  }
  const order = rules.flatMap((r) => r.extras);
  return [...total.entries()]
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([key, oz]) => (oz === null ? { key, qty: null, unit: '' } : { key, ...container(oz) }));
}

const qtyBox = (q: number | null) => (q === null ? '' : String(Math.round(q * 100) / 100));
const parsed = (text: string) => {
  const q = parseQty(text);
  return q === null || Number.isNaN(q) ? null : q;
};

/** The extras a row list should have but doesn't: what counts as "taken off" when an order is opened.
 *  One ordered as a dish counts too, so taking that dish row off later doesn't bring the extra in. */
export function missingExtras(drafts: LineDraft[], rules: ExtraRule[] = EXTRA_RULES): string[] {
  const have = new Set(drafts.filter((d) => d.extra).map((d) => d.extra));
  return extrasFor(drafts.filter((d) => !d.extra).map((d) => ({ name: d.name, qty: parsed(d.qty), unit: d.unit })), false, rules)
    .map((e) => e.key)
    .filter((k) => !have.has(k));
}

/**
 * The form's rows with their extras up to date: dish rows first, then the extras. An extra nobody has
 * changed follows its dishes (new amount, or gone when its dishes are gone). An extra someone changed
 * stays as they left it. An extra in `off` (taken off by hand) isn't added back.
 */
export function withExtras(drafts: LineDraft[], off: ReadonlySet<string>, rules: ExtraRule[] = EXTRA_RULES): LineDraft[] {
  const mains = drafts.filter((d) => !d.extra);
  const want = extrasFor(mains.map((d) => ({ name: d.name, qty: parsed(d.qty), unit: d.unit })), true, rules);
  const rows: LineDraft[] = [];
  for (const w of want) {
    const had = drafts.find((d) => d.extra === w.key);
    if (had?.extraEdited) rows.push(had);
    else if (had) rows.push({ ...had, name: had.name || w.key, qty: qtyBox(w.qty), unit: w.unit });
    else if (!off.has(w.key)) rows.push({ dishId: null, name: w.key, qty: qtyBox(w.qty), unit: w.unit, note: '', extra: w.key });
  }
  // Extras someone changed stay even when their dishes are gone: they meant them.
  for (const d of drafts) if (d.extra && d.extraEdited && !want.some((w) => w.key === d.extra)) rows.push(d);
  return [...mains, ...rows];
}
