// Menu boards on the TVs: when dishes are added, removed or renamed on Toast, Claude lays the board out again
// (which dishes go on the left and right TV, short names, photos) and then looks at the drawn pictures before
// they go live. The phone or tablet draws the pictures; this file only plans and checks.
// Kept free of Firebase so it can be tested on its own.
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

export const MODEL = 'claude-opus-5-5';
/** Most lines one TV shows. Keep in step with MAX_ROWS_PER_SIDE in src/manager/screens/poster/logic.ts. */
export const MAX_ROWS = 12;
/** Most photos next to the list on one TV. */
export const MAX_PHOTOS = 2;
/** Longest name a board shows. */
export const MAX_NAME = 34;
/** Most dishes one board may hold. */
export const MAX_ITEMS = 120;
/** Claude calls for boards per day (restaurant time), so a stuck device can't run up the bill. */
export const DAILY_LIMIT = 40;
/** Largest picture sent for the look check, as base64 characters. */
export const MAX_IMAGE_CHARS = 900_000;

const Part = z.object({
  left: z.array(z.string()).describe('Dish ids on the left TV, top to bottom'),
  right: z.array(z.string()).describe('Dish ids on the right TV, top to bottom'),
  photosLeft: z.array(z.string()).describe('Up to 2 dish ids whose photos go on the left TV (only dishes with a photo)'),
  photosRight: z.array(z.string()).describe('Up to 2 dish ids whose photos go on the right TV (only dishes with a photo)'),
});
export const Layout = z.object({
  parts: z.array(Part).describe('One entry per TV picture pair, in order'),
  names: z.array(z.object({ id: z.string(), name: z.string() })).describe('The name shown for every dish'),
});

export const Check = z.object({
  ok: z.boolean().describe('true only if both pictures look right for a restaurant TV'),
  problems: z.string().describe('What is wrong, in one or two plain sentences; empty when ok'),
});

const LAYOUT_SYSTEM = `You lay out the menu boards on the TVs of Tabla, an Indian restaurant. A board is one menu category shown on a pair of big TVs mounted high on the wall, side by side: a left TV and a right TV. Guests read them from the counter queue, about 15 to 25 feet away.

Each TV shows a list of dishes with prices (at most ${MAX_ROWS} lines) and up to ${MAX_PHOTOS} dish photos beside the list. A long category can use more than one picture pair (parts), shown one after the other.

How to lay out a board:
- Put every dish on the board exactly once, including sold-out ones (they show greyed out in their place).
- Keep the previous layout wherever it still works: same side, same order, same short names, same photos. Guests and staff are used to it. Only move what the new or removed dishes make necessary.
- Put a new dish where it belongs (next to similar dishes: all chicken together, all goat together, and so on), not simply at the end.
- Keep the two TVs balanced: the line counts may differ by at most 2.
- Names: drop menu numbers and anything in brackets that guests don't need; keep piece counts like "(6 pcs)" short, e.g. "Onion Samosa (6)". Fix obvious spelling and capitalisation (Title Case). At most ${MAX_NAME} characters. Never change what the dish is.
- Photos: only dishes that have a photo; prefer popular, in-stock dishes that are on that same TV.
- Use the same number of parts as before unless the dishes no longer fit (${MAX_ROWS} lines per TV).`;

const CHECK_SYSTEM = `You check two pictures before they go on the menu TVs of Tabla, an Indian restaurant: the left TV and the right TV of one menu board. Guests read them from about 15 to 25 feet away.

Say ok only if all of these hold:
- No text is cut off, overlapping, running off the picture, or hidden behind a photo.
- Every dish line has its price (or "Sold out today") clearly readable, lined up on the right.
- The two TVs look balanced and belong together.
- Nothing looks broken (empty board, garbled text, a photo that is not food).
Small differences in taste don't count. If something is wrong, say what in one or two plain sentences.`;

/** Plain dish list for the prompt. */
const itemLine = (i) => `${i.id} | ${i.name} | ${i.price == null ? 'no price' : '$' + Number(i.price).toFixed(2)}${i.soldOut ? ' | sold out' : ''}${i.hasPhoto ? ' | has photo' : ''}`;

/** Checks the request from the app. Returns a problem in words, or null. */
export function checkLayoutRequest(d) {
  if (!d || typeof d !== 'object') return 'No board sent.';
  if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 60) return 'The board needs a title.';
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > MAX_ITEMS) return 'The board needs its dishes.';
  for (const i of d.items) if (!i || typeof i.id !== 'string' || !i.id || typeof i.name !== 'string' || i.name.length > 200) return 'A dish is missing its name.';
  if (d.previous != null && (typeof d.previous !== 'object' || JSON.stringify(d.previous).length > 40_000)) return 'The old layout is too big.';
  if (d.parts != null && (!Number.isInteger(d.parts) || d.parts < 1 || d.parts > 10)) return 'Wrong number of parts.';
  return null;
}

export function buildLayoutRequest(d, feedback = '') {
  const prev = d.previous ? `\n\nThe layout used until now (ids that are gone were removed from the menu):\n${JSON.stringify(d.previous)}` : '\n\nThis board has no layout yet.';
  const parts = Number.isInteger(d.parts) ? `\n\nIt used ${d.parts} part(s) until now.` : '';
  const fix = feedback ? `\n\nYour last layout could not be used: ${feedback}\nPlease fix that.` : '';
  return {
    model: MODEL,
    max_tokens: 16000,
    system: LAYOUT_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Board title: ${d.title.trim()}${d.note ? `\nNote on the right TV: ${d.note}` : ''}\n\nThe dishes now on Toast, in Toast's order (id | name | price | flags):\n${d.items.map(itemLine).join('\n')}${prev}${parts}${fix}\n\nLay out the board.`,
      },
    ],
    output_config: { format: zodOutputFormat(Layout), effort: 'medium' },
  };
}

/** Checks a layout against the dishes. Returns { layout } in the app's shape, or { problem } in words. */
export function validLayout(out, items) {
  if (!out || !Array.isArray(out.parts) || !out.parts.length) return { problem: 'No parts.' };
  const ids = new Set(items.map((i) => i.id));
  const withPhoto = new Set(items.filter((i) => i.hasPhoto).map((i) => i.id));
  const seen = new Set();
  const parts = [];
  for (const [k, p] of out.parts.entries()) {
    for (const side of ['left', 'right']) {
      const list = p[side] ?? [];
      if (list.length > MAX_ROWS) return { problem: `Part ${k + 1} has ${list.length} lines on the ${side} TV; at most ${MAX_ROWS}.` };
      for (const id of list) {
        if (!ids.has(id)) return { problem: `Unknown dish id ${id}.` };
        if (seen.has(id)) return { problem: `Dish ${id} is on the board twice.` };
        seen.add(id);
      }
    }
    if (!p.left.length && !p.right.length) return { problem: `Part ${k + 1} is empty.` };
    const photos = (list) => [...new Set(list ?? [])].filter((id) => withPhoto.has(id)).slice(0, MAX_PHOTOS);
    parts.push({ left: p.left, right: p.right, photosLeft: photos(p.photosLeft), photosRight: photos(p.photosRight) });
  }
  const missing = items.filter((i) => !seen.has(i.id));
  if (missing.length) return { problem: `These dishes are missing: ${missing.map((i) => i.id).join(', ')}.` };
  const names = {};
  const given = new Map((out.names ?? []).map((n) => [n?.id, typeof n?.name === 'string' ? n.name.trim() : '']));
  for (const i of items) {
    const n = given.get(i.id);
    if (!n) return { problem: `No name for ${i.id}.` };
    if (n.length > MAX_NAME) return { problem: `The name "${n}" is longer than ${MAX_NAME} characters.` };
    names[i.id] = n;
  }
  return { layout: { parts, names } };
}

/** Asks Claude for a layout, once more with the reason when the first one can't be used. */
export async function layoutBoard(client, d) {
  let feedback = d.feedback ? String(d.feedback).slice(0, 600) : '';
  for (let tries = 0; tries < 2; tries++) {
    const res = await client.messages.parse(buildLayoutRequest(d, feedback));
    const { layout, problem } = res.parsed_output ? validLayout(res.parsed_output, d.items) : { problem: `No layout came back (stop reason ${res.stop_reason}).` };
    if (layout) return layout;
    feedback = problem;
  }
  throw Object.assign(new Error(`Layout not usable: ${feedback}`), { unusable: true });
}

export function checkCheckRequest(d) {
  if (!d || typeof d !== 'object' || typeof d.title !== 'string') return 'No pictures sent.';
  for (const k of ['left', 'right']) if (typeof d[k] !== 'string' || !d[k] || d[k].length > MAX_IMAGE_CHARS) return 'A picture is missing or too big.';
  return null;
}

/** Looks at the two drawn TV pictures. Returns { ok, problems }. */
export async function checkBoard(client, d) {
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    system: CHECK_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `Left TV of the board "${d.title}":` },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.left } },
          { type: 'text', text: 'Right TV:' },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.right } },
          { type: 'text', text: 'Can these go on the TVs?' },
        ],
      },
    ],
    output_config: { format: zodOutputFormat(Check), effort: 'medium' },
  });
  if (!res.parsed_output) return { ok: false, problems: `No answer came back (stop reason ${res.stop_reason}).` };
  return { ok: res.parsed_output.ok === true, problems: String(res.parsed_output.problems ?? '').slice(0, 600) };
}

/** The phone alert after a board changed by itself, or couldn't. */
export function boardAlertFor(d) {
  const title = typeof d?.title === 'string' ? d.title.trim().slice(0, 60) : '';
  if (!title) return null;
  if (d.what === 'updated') return { title: `Menu board updated: ${title}`, body: 'New or removed dishes on Toast. Tap to see it on the TVs, or undo.' };
  if (d.what === 'failed') return { title: `Menu board not updated: ${title}`, body: 'The dishes changed on Toast but the new board did not look right. The old one stays. Tap to update it by hand.' };
  return null;
}

/** The counter document for that day (server only). */
export const boardUsageDoc = (now) => `usage/boards-${new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Phoenix' })}`;
