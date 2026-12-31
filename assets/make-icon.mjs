/**
 * Generates assets/icon.png: a white space invader on a violet tile shaped like a macOS app icon.
 *
 * Run to regenerate it:  node assets/make-icon.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const SIZE = 1024;
const SS = 5; // samples per pixel axis (25x supersampling, for smooth tile edges)

const WHITE = [0xff, 0xff, 0xff];
const TILE = [0x80, 0x55, 0xf2];

// The tile: a rounded square with transparent margin, sized and rounded like macOS app icons.
const HALF = 412; // tile half-size -> 824px tile in a 1024 canvas (100px margin), Apple's icon grid
const RADIUS = 2 * HALF * 0.2237; // corner radius: 22.37% of the tile, as in Apple's icon grid
// Apple's continuous corners: each corner's curve starts 1.528 radii from it (not 1) and is a
// superellipse through the same middle point as a circular corner would be, so it blends into the
// straight edges gradually instead of meeting them at a sharp change of curvature.
const CORNER = RADIUS * 1.528;
const CORNER_N = -1 / Math.log2(1 - (1 - Math.SQRT1_2) * (RADIUS / CORNER));

const INVADER = [
  '..#.....#..',
  '...#...#...',
  '..#######..',
  '.##.###.##.',
  '###########',
  '#.#######.#',
  '#.#.....#.#',
  '...##.##...',
];
const CELL = 46;
/** The space around each pixel of the invader, and the radius of its corners, in cells. */
const MARGIN = 0.035;
const ROUND = 0.19;

/** Whether a point is on a lit pixel of the invader, centred on the tile. */
function insideInvader(px, py) {
  const x = (px - SIZE / 2) / CELL + INVADER[0].length / 2;
  const y = (py - SIZE / 2) / CELL + INVADER.length / 2;
  if (INVADER[Math.floor(y)]?.[Math.floor(x)] !== '#') return false;
  const straight = 0.5 - MARGIN - ROUND;
  const dx = Math.max(Math.abs((x % 1) - 0.5) - straight, 0);
  const dy = Math.max(Math.abs((y % 1) - 0.5) - straight, 0);
  return Math.hypot(dx, dy) <= ROUND;
}

// The subtle 3D finish: a vertical gradient on the tile and a thin rim lit on top and shaded at
// the bottom.
const GRADIENT = 0.14; // how much lighter the top (and darker the bottom) of the tile is
const RIM = 5; // rim width in pixels
const RIM_LIGHT = 0.16; // white mixed into the top rim
const RIM_SHADE = 0.22; // black mixed into the bottom rim

// The shadow: the tile's shape dropped 10px and blurred (a Gaussian
// of about 5px), at 30% opacity.
const SHADOW_Y = 10;
const SHADOW_SIGMA = 5;
const SHADOW_ALPHA = 0.3;

/** Whether a point is inside the tile, grown by `grow` pixels on every side (negative shrinks). */
function insideTile(px, py, grow = 0) {
  const half = HALF + grow;
  const corner = CORNER + grow;
  const ax = Math.abs(px - SIZE / 2);
  const ay = Math.abs(py - SIZE / 2);
  if (ax > half || ay > half) return false;
  const qx = Math.max(ax - (half - corner), 0) / corner;
  const qy = Math.max(ay - (half - corner), 0) / corner;
  return qx ** CORNER_N + qy ** CORNER_N <= 1;
}

/** Signed distance (pixels) from a point to the tile's edge: positive outside, negative inside. */
function tileDistance(px, py) {
  let low = -HALF / 2;
  let high = SHADOW_SIGMA * 4 + 1;
  if (!insideTile(px, py, high)) return high;
  for (let step = 0; step < 12; step++) {
    const mid = (low + high) / 2;
    if (insideTile(px, py, mid)) high = mid;
    else low = mid;
  }
  return high;
}

/** The standard normal distribution's cumulative function (Abramowitz–Stegun approximation). */
function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const density = Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
  const tail =
    density *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}

/** `colour` mixed toward white (amount > 0) or black (amount < 0). */
const shade = (colour, amount) =>
  colour.map((c) => (amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));

/** One sample: [r, g, b, a]. Outside the tile, only the drop shadow (or nothing). */
function sample(px, py) {
  if (!insideTile(px, py)) {
    const distance = tileDistance(px, py - SHADOW_Y);
    if (distance > SHADOW_SIGMA * 4) return [0, 0, 0, 0];
    return [0, 0, 0, SHADOW_ALPHA * (1 - normalCdf(distance / SHADOW_SIGMA))];
  }
  if (insideInvader(px, py)) return [...WHITE, 1];
  const down = (py - (SIZE / 2 - HALF)) / (2 * HALF); // 0 at the top edge, 1 at the bottom
  let colour = shade(TILE, GRADIENT * (1 - 2 * down));
  if (!insideTile(px, py, -RIM)) {
    colour = shade(colour, down < 0.5 ? RIM_LIGHT * (1 - 2 * down) : -RIM_SHADE * (2 * down - 1));
  }
  return [...colour, 1];
}

// --- render (premultiplied averaging so the tile edge anti-aliases against transparency) ---
console.log(`rendering ${SIZE}x${SIZE} at ${SS}x${SS} supersampling…`);
const rgba = Buffer.alloc(SIZE * SIZE * 4);
const n2 = SS * SS;
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let sr = 0,
      sg = 0,
      sb = 0,
      sa = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const c = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
        sr += c[0] * c[3];
        sg += c[1] * c[3];
        sb += c[2] * c[3];
        sa += c[3];
      }
    }
    const i = (y * SIZE + x) * 4;
    rgba[i] = sa ? Math.round(sr / sa) : 0;
    rgba[i + 1] = sa ? Math.round(sg / sa) : 0;
    rgba[i + 2] = sa ? Math.round(sb / sa) : 0;
    rgba[i + 3] = Math.round((sa / n2) * 255);
  }
}

// --- PNG encode (RGBA, filter 0) ---
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type RGBA
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter: none
  rgba.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const outDir = import.meta.dirname;
const outPath = path.join(outDir, 'icon.png');
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${(png.length / 1024).toFixed(0)} KB)`);
