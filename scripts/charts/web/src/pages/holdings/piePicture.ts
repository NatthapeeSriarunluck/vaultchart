// The pie as a picture to keep: drawn on a canvas with the colours and the type of the app, so that nothing has to be sent anywhere for it. It is the same from a phone.
import { callouts, highest } from '../../charts/callouts';
import { slice } from '../../charts/Donut';
import { logoOf } from '../../ds/Logo';

const WIDE = 1200, EDGE = 64, HEAD = 150, FOOT = 72, SHARP = 2;      // px; the picture has twice as many, for a sharp screen
const LABEL = 300, STEP = 62, LEAST = 660, RING = 420, LOGO = 40, SPACE = 12, SWATCH = 14;
const DONUT = 200;      // the size that `slice` draws in

/** `colour`: a token, and none for the cash. `ticker`: whose logo it has. `share`: the part of the whole, and `says` the same in words. */
export type Piece = { name: string; company?: string; ticker?: string; colour?: string; share: number; says: string };
export type Kept = { title: string; until: string; count: string; pieces: Piece[] };

/** The logo, or nothing when there is none. */
async function logo(ticker?: string): Promise<HTMLImageElement | undefined> {
  const src = ticker && logoOf(ticker);
  if (!src) return undefined;
  const image = Object.assign(new Image(), { src });
  try { await image.decode(); return image; } catch { return undefined; }      // the first letter stands in its place, as on the page
}

export async function piePicture({ title, until, count, pieces }: Kept): Promise<Blob> {
  const css = getComputedStyle(document.documentElement), token = (name: string) => css.getPropertyValue(`--color-${name}`).trim(), sans = css.getPropertyValue('--font-sans').trim();
  const TITLE = `600 34px ${sans}`, NAME = `600 20px ${sans}`, SHARE = `400 20px ${sans}`, SMALL = `400 16px ${sans}`, COUNT = `400 24px ${sans}`;
  const [logos] = await Promise.all([Promise.all(pieces.map(p => logo(p.ticker))), ...[TITLE, NAME, SHARE].map(font => document.fonts.load(font, title))]);      // text on a canvas does not wait for its font
  const shares = pieces.map(p => p.share), width = WIDE - 2 * EDGE, height = highest(shares, STEP, LEAST), high = HEAD + height + FOOT;
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDE * SHARP, height: high * SHARP }), g = canvas.getContext('2d')!;
  g.scale(SHARP, SHARP);
  const wide = (text: string, font: string) => { g.font = font; return g.measureText(text).width; };
  const write = (text: string, font: string, colour: string, x: number, y: number, align: CanvasTextAlign = 'left') => { g.font = font; g.fillStyle = token(colour); g.textAlign = align; g.fillText(text, x, y); };
  const cut = (text: string, font: string, most: number) => { if (wide(text, font) <= most) return text; let n = text.length; while (n > 1 && wide(text.slice(0, n) + '…', font) > most) n--; return text.slice(0, n).trimEnd() + '…'; };

  g.fillStyle = token('bg'); g.fillRect(0, 0, WIDE, high);
  write(title, TITLE, 'ink', EDGE, EDGE + 28);
  write(until, SMALL, 'dim', WIDE - EDGE, EDGE + 26, 'right');
  g.translate(EDGE, HEAD);

  const places = callouts(shares, { width, height, ring: RING, label: LABEL, step: STEP }), hatch = hatched(g, token('panel'), token('dim')), fill = (p: Piece) => p.colour ? token(p.colour) : hatch;
  g.strokeStyle = token('dim'); g.lineWidth = 1.5;
  for (const { line } of places) { g.beginPath(); for (const p of line) g.lineTo(p.x, p.y); g.stroke(); }

  g.save();
  g.translate((width - RING) / 2, (height - RING) / 2); g.scale(RING / DONUT, RING / DONUT);
  g.strokeStyle = token('bg'); g.lineWidth = pieces.length > 1 ? 2 : 0.01;
  pieces.reduce((from, p) => { const path = new Path2D(slice(from, from + p.share)); g.fillStyle = fill(p); g.fill(path); g.stroke(path); return from + p.share; }, 0);
  g.restore();
  write(count, COUNT, 'ink', width / 2, height / 2 + 8, 'center');

  pieces.forEach((p, i) => {
    const { side, y } = places[i], right = side === 'right', edge = right ? width - LABEL + SPACE : LABEL - SPACE, pictured = p.ticker !== undefined, room = LABEL - 2 * SPACE - LOGO;
    if (pictured) mark(p, logos[i], right ? edge : edge - LOGO, y - LOGO / 2);
    const inner = pictured ? edge + (right ? 1 : -1) * (LOGO + SPACE) : edge, name = cut(p.name, NAME, room - SWATCH - 16 - wide(p.says, SHARE)), long = SWATCH + 8 + wide(name, NAME) + 8 + wide(p.says, SHARE);
    const start = right ? inner : inner - long, base = p.company ? y - 3 : y + 7;
    g.fillStyle = fill(p); g.beginPath(); g.roundRect(start, base - SWATCH, SWATCH, SWATCH, 3); g.fill();
    write(name, NAME, 'ink', start + SWATCH + 8, base);
    write(p.says, SHARE, 'text', start + long - wide(p.says, SHARE), base);
    if (p.company) write(cut(p.company, SMALL, room), SMALL, 'dim', inner, y + 19, right ? 'left' : 'right');
  });
  return new Promise((done, failed) => canvas.toBlob(blob => { if (blob) done(blob); else failed(new Error('The browser made no picture.')); }, 'image/png'));

  function mark(p: Piece, image: HTMLImageElement | undefined, x: number, y: number) {
    g.save();
    g.beginPath(); g.roundRect(x, y, LOGO, LOGO, LOGO / 4); g.clip();
    g.fillStyle = image ? 'white' : token('raised'); g.fillRect(x, y, LOGO, LOGO);
    if (image) g.drawImage(image, x, y, LOGO, LOGO);
    else write(p.name[0], NAME, 'dim', x + LOGO / 2, y + LOGO / 2 + 7, 'center');
    g.restore();
  }
}

/** The lines of the cash, as Donut has them. */
function hatched(g: CanvasRenderingContext2D, ground: string, line: string): CanvasPattern {
  const size = 6, tile = Object.assign(document.createElement('canvas'), { width: size * SHARP, height: size * SHARP }), t = tile.getContext('2d')!;
  t.scale(SHARP, SHARP);
  t.fillStyle = ground; t.fillRect(0, 0, size, size);
  t.fillStyle = line; t.fillRect(0, 0, 1.5, size);
  const pattern = g.createPattern(tile, 'repeat')!;
  pattern.setTransform(new DOMMatrix().rotate(45).scale(1 / SHARP));
  return pattern;
}
