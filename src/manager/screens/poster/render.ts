// Poster maker: draws one 1920x1080 TV picture on a canvas. The colours here are the poster's own (a picture's
// content, like a photo), made for big TVs seen from far away; the app's look still comes from theme.css.
import antonUrl from './fonts/anton.woff2?url';
import serifUrl from './fonts/instrument-serif.woff2?url';
import interUrl from './fonts/inter.woff2?url';
import { rowSize, type BoardSide } from './logic';

export const W = 1920;
export const H = 1080;
// Kept inside the TV's edges (overscan): 96 px left and right, 54 px top and bottom.
const PX = 96;
const PY = 54;

const C = {
  night: '#15100c',
  cream: '#f7efe3',
  dim: '#e2d6c4',
  turmeric: '#f3b23a',
  veg: '#2f9a45',
  nonVeg: '#c9302c',
  line: 'rgba(226,214,196,0.16)',
};
const SERIF = "'Poster Serif', Georgia, 'Times New Roman', serif";
const TALL = "'Poster Tall', Impact, 'Arial Narrow', sans-serif";
const SANS = "'Poster Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export type Img = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export interface SpecialData {
  top: string;
  name: string;
  line: string;
  price: string;
  when: string;
  photo: Img | null;
}

export interface BoardData {
  title: string;
  note: string;
  side: BoardSide;
  /** Photos for side.photoIds, in the same order (null: none). */
  photos: (Img | null)[];
  /** Names under the photos. */
  photoNames: string[];
  /** Rows on the busier TV of the pair, so both TVs use the same size. */
  rowsMax: number;
}

let fonts: Promise<void> | null = null;
/** Loads the poster fonts once (shipped with the app, so it works offline). Never throws: a font that can't load
 *  falls back to the phone's own. */
export function loadFonts(): Promise<void> {
  if (!fonts) {
    fonts = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
      const list = [new FontFace('Poster Tall', `url(${antonUrl})`), new FontFace('Poster Serif', `url(${serifUrl})`), new FontFace('Poster Sans', `url(${interUrl})`, { weight: '100 900' })];
      await Promise.all(
        list.map(async (f) => {
          try {
            document.fonts.add(await f.load());
          } catch {
            /* the phone's own font is used */
          }
        }),
      );
    })();
  }
  return fonts;
}

/** Opens a photo (a Blob) for drawing. Throws when it isn't a picture. */
export function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      ok(img);
      setTimeout(() => URL.revokeObjectURL(url), 0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      fail(new Error('not a picture'));
    };
    img.src = url;
  });
}

const size = (img: Img) => ({ w: 'naturalWidth' in img ? img.naturalWidth : img.width, h: 'naturalHeight' in img ? img.naturalHeight : img.height });

/** Draws `img` to fill the box, cropping the overflow (like CSS object-fit: cover), with rounded corners. */
function cover(ctx: CanvasRenderingContext2D, img: Img, x: number, y: number, w: number, h: number, radius = 0) {
  const s = size(img);
  if (!s.w || !s.h) return;
  const k = Math.max(w / s.w, h / s.h);
  const sw = w / k;
  const sh = h / k;
  ctx.save();
  if (radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
  }
  ctx.drawImage(img, (s.w - sw) / 2, (s.h - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}

const font = (weight: number, px: number, family: string) => `${weight} ${px}px ${family}`;

/** Splits text into lines that fit `maxW`; a word longer than a line is kept whole (fitText shrinks it). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && ctx.measureText(next).width > maxW) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** The biggest font (from `max` down to `min`) at which `text` fits in `maxLines` lines of `maxW`. Returns the
 *  size and the lines; at `min` extra lines are cut with "…". */
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, max: number, min: number, maxW: number, maxLines: number): { px: number; lines: string[] } {
  for (let px = max; px >= min; px -= 4) {
    ctx.font = font(weight, px, family);
    const lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { px, lines };
  }
  ctx.font = font(weight, min, family);
  const lines = wrap(ctx, text, maxW).slice(0, maxLines).map((l) => ellipsize(ctx, l, maxW));
  return { px: min, lines };
}

/** Cuts a line with "…" so it fits `maxW` (the font must already be set). */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

function eyebrow(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number) {
  ctx.font = font(700, 34, SANS);
  ctx.fillStyle = C.turmeric;
  ctx.letterSpacing = '5px';
  ctx.fillText(ellipsize(ctx, text.toUpperCase(), maxW), x, y);
  ctx.letterSpacing = '0px';
}

function base(ctx: CanvasRenderingContext2D) {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
}

/** A warm glow, so a poster without a photo isn't flat black. */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, 1100);
  g.addColorStop(0, 'rgba(233,119,45,0.28)');
  g.addColorStop(1, 'rgba(233,119,45,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Special poster, left TV: the photo with the name on it, or the name large when there is no photo. */
export function drawSpecialLeft(ctx: CanvasRenderingContext2D, d: SpecialData) {
  base(ctx);
  const maxW = W - PX * 2;
  if (d.photo) {
    cover(ctx, d.photo, 0, 0, W, H);
    const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
    g.addColorStop(0, 'rgba(21,16,12,0)');
    g.addColorStop(1, 'rgba(21,16,12,0.9)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const t = fitText(ctx, d.name, 400, SERIF, 150, 96, maxW, 2);
    const lh = Math.round(t.px * 0.98);
    let y = H - PY - 30 - lh * (t.lines.length - 1);
    if (d.top) eyebrow(ctx, d.top, PX, y - t.px * 0.9 - 26, maxW);
    ctx.font = font(400, t.px, SERIF);
    ctx.fillStyle = '#ffffff';
    for (const l of t.lines) {
      ctx.fillText(l, PX, y);
      y += lh;
    }
    return;
  }
  glow(ctx, W * 0.3, H * 0.4);
  const t = fitText(ctx, d.name, 400, SERIF, 190, 110, maxW, 3);
  const lh = Math.round(t.px * 1.0);
  const block = (d.top ? 70 : 0) + lh * t.lines.length;
  let y = (H - block) / 2 + (d.top ? 70 : 0) + t.px * 0.8;
  if (d.top) eyebrow(ctx, d.top, PX, (H - block) / 2 + 30, maxW);
  ctx.font = font(400, t.px, SERIF);
  ctx.fillStyle = C.cream;
  for (const l of t.lines) {
    ctx.fillText(l, PX, y);
    y += lh;
  }
}

/** Special poster, right TV: name, one line, price and when. */
export function drawSpecialRight(ctx: CanvasRenderingContext2D, d: SpecialData) {
  base(ctx);
  const maxW = W - PX * 2;
  const name = fitText(ctx, d.name, 400, SERIF, 128, 80, maxW, 2);
  ctx.font = font(400, 40, SANS);
  const line = d.line ? wrap(ctx, d.line, 1400).slice(0, 3).map((l) => ellipsize(ctx, l, 1400)) : [];
  // Heights of each part, to centre the whole block.
  const parts = [
    d.top ? 34 + 34 : 0,
    name.lines.length * name.px * 1.02 + 10,
    line.length ? line.length * 54 + 10 : 0,
    d.price ? 230 + 40 : 0,
    d.when ? 84 + 40 : 0,
  ];
  let y = Math.max(PY + 20, (H - parts.reduce((a, b) => a + b, 0)) / 2);
  if (d.top) {
    eyebrow(ctx, d.top, PX, y + 30, maxW);
    y += parts[0];
  }
  ctx.font = font(400, name.px, SERIF);
  ctx.fillStyle = C.cream;
  for (const l of name.lines) {
    y += name.px * 1.02;
    ctx.fillText(l, PX, y - name.px * 0.2);
  }
  y += 10;
  ctx.font = font(400, 40, SANS);
  ctx.fillStyle = C.dim;
  for (const l of line) {
    y += 54;
    ctx.fillText(l, PX, y - 12);
  }
  if (line.length) y += 10;
  if (d.price) {
    y += 40 + 230;
    ctx.font = font(400, 230, TALL);
    ctx.fillStyle = C.turmeric;
    ctx.fillText(ellipsize(ctx, d.price, maxW), PX, y - 18);
  }
  if (d.when) {
    y += 40;
    ctx.font = font(600, 40, SANS);
    const text = ellipsize(ctx, d.when, maxW - 80);
    const w = ctx.measureText(text).width + 72;
    ctx.strokeStyle = C.turmeric;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(PX, y, w, 84, 42);
    ctx.stroke();
    ctx.fillStyle = C.cream;
    ctx.fillText(text, PX + 36, y + 56);
  }
  mark(ctx);
}

function mark(ctx: CanvasRenderingContext2D) {
  ctx.font = font(400, 52, SERIF);
  ctx.fillStyle = C.dim;
  ctx.textAlign = 'right';
  ctx.fillText('Tabla', W - PX, H - PY - 6);
  ctx.textAlign = 'left';
}

function vegMark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, nonVeg: boolean) {
  const col = nonVeg ? C.nonVeg : C.veg;
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(3, s * 0.15);
  ctx.beginPath();
  ctx.roundRect(x, y, s, s, s * 0.18);
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s / 2, s * 0.24, 0, Math.PI * 2);
  ctx.fill();
}

/** A menu board TV: title (left TV) or note (right TV), the list with prices, and up to two photos. */
export function drawBoard(ctx: CanvasRenderingContext2D, which: 'left' | 'right', d: BoardData) {
  base(ctx);
  const photos = d.photos.map((p, i) => ({ p, name: d.photoNames[i] ?? '' })).filter((x) => !!x.p);
  const photoW = 560;
  const listX = PX;
  const listW = photos.length ? W - PX * 2 - photoW - 72 : 1540;
  // Header: the title on the left TV; the note (if any) on the right TV, at the same height so the lists line up.
  const headTop = PY + 10;
  const headH = 150;
  if (which === 'left') {
    const t = fitText(ctx, d.title, 400, SERIF, 112, 72, listW, 1);
    ctx.font = font(400, t.px, SERIF);
    ctx.fillStyle = C.cream;
    ctx.fillText(t.lines[0] ?? '', listX, headTop + 100);
  } else if (d.note) {
    const t = fitText(ctx, d.note, 500, SANS, 40, 34, listW, 2);
    ctx.font = font(500, t.px, SANS);
    ctx.fillStyle = C.dim;
    t.lines.forEach((l, i) => ctx.fillText(l, listX, headTop + 60 + i * t.px * 1.3));
  }

  const top = headTop + headH;
  const height = H - PY - top;
  const { row, font: px } = rowSize(Math.max(d.rowsMax, d.side.rows.length, 1), height);
  const marks = d.side.rows.some((r) => r.nonVeg !== null);
  const s = Math.round(px * 0.52);
  d.side.rows.forEach((r, i) => {
    const y = top + i * row;
    const base = y + row / 2 + px * 0.36;
    // A sold-out dish stays in its place, dimmed, with "Sold out today" where the price goes.
    ctx.globalAlpha = r.soldOut ? 0.45 : 1;
    let x = listX;
    if (marks && r.nonVeg !== null) {
      vegMark(ctx, x, y + row / 2 - s / 2, s, r.nonVeg);
    }
    if (marks) x += s + 22;
    const right = r.soldOut ? 'Sold out today' : r.price;
    ctx.font = r.soldOut ? font(500, Math.round(px * 0.72), SANS) : font(500, px, SANS);
    ctx.fillStyle = r.soldOut ? C.dim : C.turmeric;
    ctx.textAlign = 'right';
    ctx.fillText(right, listX + listW, base);
    ctx.textAlign = 'left';
    const priceW = right ? ctx.measureText(right).width + 28 : 0;
    const nameW = listX + listW - priceW - x;
    // Long names shrink a little before they are cut.
    let n = px;
    ctx.font = font(600, n, SANS);
    while (n > px * 0.8 && ctx.measureText(r.name).width > nameW) {
      n -= 2;
      ctx.font = font(600, n, SANS);
    }
    ctx.fillStyle = C.cream;
    ctx.fillText(ellipsize(ctx, r.name, nameW), x, base);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.line;
    ctx.fillRect(listX, y + row - 2, listW, 2);
  });

  if (photos.length) {
    const x = W - PX - photoW;
    const ph = 420;
    const gap = 48;
    const total = photos.length * (ph + 56) + (photos.length - 1) * (gap - 56 + 20);
    let y = Math.max(PY + 10, (H - total) / 2);
    for (const { p, name } of photos) {
      cover(ctx, p!, x, y, photoW, ph, 28);
      ctx.font = font(500, 34, SANS);
      ctx.fillStyle = C.dim;
      ctx.fillText(ellipsize(ctx, name, photoW), x, y + ph + 44);
      y += ph + 56 + gap;
    }
  }
}

/** Draws with `paint` on a fresh 1920x1080 canvas. */
export function paintCanvas(paint: (ctx: CanvasRenderingContext2D) => void, canvas: HTMLCanvasElement = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This phone could not draw the poster.');
  paint(ctx);
  return canvas;
}

/** The canvas as a JPEG for the TVs. */
export function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('This phone could not save the poster.'))), 'image/jpeg', 0.9));
}
