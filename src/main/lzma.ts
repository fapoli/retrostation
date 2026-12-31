/** The settings that CHD files use for LZMA: literal context and position bits. */
const LC = 3;
const PB = 2;
const HALF = 1024;

const table = (size: number): Uint16Array => new Uint16Array(size).fill(HALF);

interface Lengths {
  choice: Uint16Array;
  low: Uint16Array;
  mid: Uint16Array;
  high: Uint16Array;
}

const lengths = (): Lengths => ({
  choice: table(2),
  low: table(16 << 3),
  mid: table(16 << 3),
  high: table(256),
});

/** Unpacks LZMA data that comes without a header, given its size once unpacked. */
export function unlzma(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 1;
  let range = 0xffffffff;
  let code = 0;
  for (let i = 0; i < 4; i++) code = ((code << 8) | input[at++]) >>> 0;

  const normalize = (): void => {
    if (range >= 0x1000000) return;
    range = (range << 8) >>> 0;
    code = ((code << 8) | (input[at++] ?? 0)) >>> 0;
  };
  const bit = (odds: Uint16Array, i: number): number => {
    normalize();
    const bound = (range >>> 11) * odds[i];
    if (code < bound) {
      range = bound;
      odds[i] += (2048 - odds[i]) >> 5;
      return 0;
    }
    range = (range - bound) >>> 0;
    code = (code - bound) >>> 0;
    odds[i] -= odds[i] >> 5;
    return 1;
  };
  const tree = (odds: Uint16Array, start: number, bits: number): number => {
    let node = 1;
    for (let i = 0; i < bits; i++) node = (node << 1) | bit(odds, start + node);
    return node - (1 << bits);
  };
  const reverse = (odds: Uint16Array, start: number, bits: number): number => {
    let node = 1;
    let value = 0;
    for (let i = 0; i < bits; i++) {
      const next = bit(odds, start + node);
      node = (node << 1) | next;
      value |= next << i;
    }
    return value;
  };
  const direct = (bits: number): number => {
    let value = 0;
    for (let i = 0; i < bits; i++) {
      normalize();
      range >>>= 1;
      const next = code >= range ? 1 : 0;
      if (next) code = (code - range) >>> 0;
      value = value * 2 + next;
    }
    return value;
  };
  const lengthOf = ({ choice, low, mid, high }: Lengths, position: number): number => {
    if (!bit(choice, 0)) return 2 + tree(low, position << 3, 3);
    if (!bit(choice, 1)) return 10 + tree(mid, position << 3, 3);
    return 18 + tree(high, 0, 8);
  };

  const literals = table(0x300 << LC);
  const isMatch = table(12 << 4);
  const isRepeat = table(12);
  const isRepeat0 = table(12);
  const isRepeat0Long = table(12 << 4);
  const isRepeat1 = table(12);
  const isRepeat2 = table(12);
  const slots = table(4 << 6);
  const special = table(128);
  const align = table(16);
  const matches = lengths();
  const repeats = lengths();
  let state = 0;
  let [r0, r1, r2, r3] = [0, 0, 0, 0];

  for (let done = 0; done < size;) {
    const position = done & ((1 << PB) - 1);
    if (!bit(isMatch, (state << 4) + position)) {
      const start = 0x300 * ((done ? out[done - 1] : 0) >> (8 - LC));
      let symbol = 1;
      if (state >= 7) {
        let match = out[done - r0 - 1];
        while (symbol < 0x100) {
          const expected = (match >> 7) & 1;
          match <<= 1;
          const next = bit(literals, start + ((1 + expected) << 8) + symbol);
          symbol = (symbol << 1) | next;
          if (next !== expected) break;
        }
      }
      while (symbol < 0x100) symbol = (symbol << 1) | bit(literals, start + symbol);
      out[done++] = symbol;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let length: number;
    if (bit(isRepeat, state)) {
      if (!bit(isRepeat0, state)) {
        if (!bit(isRepeat0Long, (state << 4) + position)) {
          state = state < 7 ? 9 : 11;
          out[done] = out[done - r0 - 1];
          done++;
          continue;
        }
      } else if (!bit(isRepeat1, state)) {
        [r0, r1] = [r1, r0];
      } else if (!bit(isRepeat2, state)) {
        [r0, r1, r2] = [r2, r0, r1];
      } else {
        [r0, r1, r2, r3] = [r3, r0, r1, r2];
      }
      length = lengthOf(repeats, position);
      state = state < 7 ? 8 : 11;
    } else {
      [r1, r2, r3] = [r0, r1, r2];
      length = lengthOf(matches, position);
      state = state < 7 ? 7 : 10;
      const slot = tree(slots, Math.min(length - 2, 3) << 6, 6);
      r0 = slot;
      if (slot >= 4) {
        const bits = (slot >> 1) - 1;
        r0 = (2 | (slot & 1)) * 2 ** bits;
        if (slot < 14) r0 += reverse(special, r0 - slot, bits);
        else r0 += direct(bits - 4) * 16 + reverse(align, 0, 4);
      }
      if (r0 === 0xffffffff) break;
    }
    if (r0 >= done) throw new Error('invalid LZMA data');
    for (let i = 0; i < length && done < size; i++, done++) out[done] = out[done - r0 - 1];
  }
  return out;
}
