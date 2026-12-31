/** The brightest a pixel can be and still count as black, and how much of a shape has to be. */
const DARK = 72;
const MOSTLY = 0.92;
const LIGHT = 242;

/**
 * Makes black letters visible on a dark background: every separate shape of a logo that is black
 * all over turns white. Shapes with some colour keep their black outlines. Changes the pixels,
 * four bytes each with the alpha last, and returns whether anything did change.
 */
export function lightenBlackShapes(pixels: Uint8Array, width: number, height: number): boolean {
  const seen = new Uint8Array(width * height);
  const alpha = (i: number): number => pixels[i * 4 + 3];
  let changed = false;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || alpha(start) < 24) continue;
    const shape = [start];
    seen[start] = 1;
    let solid = 0;
    let dark = 0;
    for (let n = 0; n < shape.length; n++) {
      const i = shape[n];
      if (alpha(i) > 160) {
        solid++;
        const brightest = Math.max(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]);
        if (brightest < DARK) dark++;
      }
      const x = i % width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const next = i + dy * width + dx;
          if (x + dx < 0 || x + dx >= width || next < 0 || next >= seen.length) continue;
          if (seen[next] || alpha(next) < 24) continue;
          seen[next] = 1;
          shape.push(next);
        }
      }
    }
    if (solid === 0 || dark / solid < MOSTLY) continue;
    changed = true;
    for (const i of shape) {
      const light = Math.round((LIGHT * alpha(i)) / 255);
      pixels.fill(light, i * 4, i * 4 + 3);
    }
  }
  return changed;
}

/** The part of a logo with something in it, without the empty border around. Null if it is all empty. */
export function inkOf(
  pixels: Uint8Array,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } | null {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let i = 0; i < width * height; i++) {
    if (pixels[i * 4 + 3] < 24) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
