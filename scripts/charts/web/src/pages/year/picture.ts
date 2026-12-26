// The seven findings as a picture to keep: drawn on a canvas with the colours and the type of the app, so that nothing has to be sent anywhere for it.
const WIDE = 1200, EDGE = 72, NAME = 330, SHARP = 2;      // px; the picture has twice as many, for a sharp screen
const LINE = 36, GAP = 26;

/** The lines a text takes in that width, in the font that the canvas is set to. */
export function wrapped(text: string, most: number, width: (text: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && width(longer) > most) { lines.push(line); line = word; } else line = longer;
  }
  return line ? [...lines, line] : lines;
}

export type Kept = { title: string; until: string; how: string; rows: { name: string; text: string }[] };
export async function picture({ title, until, how, rows }: Kept): Promise<Blob> {
  const css = getComputedStyle(document.documentElement), token = (name: string) => css.getPropertyValue(name).trim(), serif = `${token('--font-serif')}`, sans = token('--font-sans');
  const TITLE = `400 44px ${serif}`, SAID = `400 26px ${serif}`, SMALL = `500 20px ${sans}`;
  // Text on a canvas does not wait for its font. One of the family, the stand-in, is missing where neither Georgia nor Gelasio is installed, as on Android and Linux: the picture can do without it.
  await Promise.allSettled([TITLE, SAID, SMALL].map(font => document.fonts.load(font, title)));
  await document.fonts.ready;
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, room = WIDE - 2 * EDGE - NAME;
  g.font = SAID;
  const said = rows.map(row => wrapped(row.text, room, text => g.measureText(text).width)), top = EDGE + 100, high = top + said.reduce((sum, lines) => sum + lines.length * LINE + 2 * GAP, 0) + EDGE + LINE;
  canvas.width = WIDE * SHARP; canvas.height = high * SHARP;
  g.scale(SHARP, SHARP);
  const write = (text: string, font: string, colour: string, x: number, y: number, align: CanvasTextAlign = 'left') => { g.font = font; g.fillStyle = token(colour); g.textAlign = align; g.fillText(text, x, y); };
  const rule = (y: number) => { g.fillStyle = token('--color-line'); g.fillRect(EDGE, y, WIDE - 2 * EDGE, 1); };
  g.fillStyle = token('--color-bg'); g.fillRect(0, 0, WIDE, high);
  write(title, TITLE, '--color-ink', EDGE, EDGE + 40);
  write(until, SMALL, '--color-dim', WIDE - EDGE, EDGE + 36, 'right');
  let y = top;
  rows.forEach((row, i) => {
    rule(y);
    write(row.name, SMALL, '--color-dim', EDGE, y + GAP + 24);
    said[i].forEach((text, n) => write(text, SAID, '--color-ink', EDGE + NAME, y + GAP + 25 + n * LINE));
    y += said[i].length * LINE + 2 * GAP;
  });
  rule(y);
  write(how, SMALL, '--color-dim', EDGE, y + LINE);
  return new Promise((done, failed) => canvas.toBlob(blob => { if (blob) done(blob); else failed(new Error('The browser made no picture.')); }, 'image/png'));
}
