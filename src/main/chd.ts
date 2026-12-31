import type { FileHandle } from 'node:fs/promises';
import { inflateRawSync, zstdDecompressSync } from 'node:zlib';
import { unlzma } from './lzma.ts';

/** A frame of a CD: the sector and its subcode. */
const FRAME = 2448;
const RAW = 2352;
/**
 * What a hunk can be, besides packed in one of four ways. `SAME_AGAIN` is the same as the hunk that
 * was last repeated, and `SAME_NEXT` as the one after it.
 */
const [PLAIN, SAME, RLE_SMALL, RLE_LARGE, SAME_AGAIN, SAME_NEXT] = [4, 5, 7, 8, 9, 10];

/** A compressed disc image. */
export interface Chd {
  /** The tags of its notes, which tell a CD, a DVD and a GD-ROM apart. */
  tags: Set<string>;
  /** How many bytes each sector takes, and where the next one starts. */
  sector: number;
  read(start: number, length: number): Promise<Buffer>;
}

/** Reads bits from the most significant one. */
class Bits {
  private at = 0;
  private bytes: Buffer;

  constructor(bytes: Buffer) {
    this.bytes = bytes;
  }

  read(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++, this.at++) {
      value = value * 2 + (((this.bytes[this.at >> 3] ?? 0) >> (7 - (this.at & 7))) & 1);
    }
    return value;
  }
}

/** Reads a Huffman tree of 16 codes, and returns how to read one of its codes. */
function huffman(bits: Bits): () => number {
  const sizes: number[] = [];
  while (sizes.length < 16) {
    const size = bits.read(4);
    if (size !== 1) {
      sizes.push(size);
      continue;
    }
    const repeated = bits.read(4);
    const times = repeated === 1 ? 1 : bits.read(4) + 3;
    for (let i = 0; i < times; i++) sizes.push(repeated);
  }
  const codes = new Map<string, number>();
  let start = 0;
  for (let size = 32; size > 0; size--) {
    let code = start;
    for (let i = 0; i < 16; i++) if (sizes[i] === size) codes.set(`${size}/${code++}`, i);
    start = code >> 1;
  }
  return () => {
    let code = 0;
    for (let size = 1; size <= 8; size++) {
      code = code * 2 + bits.read(1);
      const found = codes.get(`${size}/${code}`);
      if (found !== undefined) return found;
    }
    throw new Error('invalid CHD map');
  };
}

function unpack(method: string, data: Buffer, size: number): Buffer {
  if (method === 'zlib') return inflateRawSync(data);
  if (method === 'zstd') return zstdDecompressSync(data);
  if (method === 'lzma') return Buffer.from(unlzma(data, size));
  throw new Error(`CHD packed with ${method}`);
}

const CD_METHODS: Record<string, string> = { cdzl: 'zlib', cdlz: 'lzma', cdzs: 'zstd' };

/** Unpacks the sectors of a CD, which go apart from their subcode. */
function unpackCd(method: string, data: Buffer, size: number): Buffer {
  const frames = size / FRAME;
  const flags = Math.ceil(frames / 8);
  const wide = size < 65536 ? 2 : 3;
  const packed = data.subarray(flags + wide, flags + wide + data.readUIntBE(flags, wide));
  const sectors = unpack(CD_METHODS[method] ?? method, packed, frames * RAW);
  const out = Buffer.alloc(size);
  for (let i = 0; i < frames; i++) sectors.copy(out, i * FRAME, i * RAW, (i + 1) * RAW);
  return out;
}

/** Opens a CHD file to read parts of the disc inside. Null when it isn't one, or is an old one. */
export async function openChd(file: FileHandle): Promise<Chd | null> {
  const take = async (at: number, length: number): Promise<Buffer> => {
    const bytes = Buffer.alloc(length);
    await file.read(bytes, 0, length, at);
    return bytes;
  };
  const header = await take(0, 124);
  if (header.toString('latin1', 0, 8) !== 'MComprHD' || header.readUInt32BE(12) !== 5) return null;
  const methods = [16, 20, 24, 28].map((at) => header.toString('latin1', at, at + 4));
  const hunk = header.readUInt32BE(56);
  const hunks = Math.ceil(Number(header.readBigUInt64BE(32)) / hunk);
  const map = Number(header.readBigUInt64BE(40));

  const tags = new Set<string>();
  for (let at = Number(header.readBigUInt64BE(48)); at;) {
    const note = await take(at, 16);
    tags.add(note.toString('latin1', 0, 4));
    at = Number(note.readBigUInt64BE(8));
  }

  const sector = header.readUInt32BE(60);
  const discOf = (readHunk: (hunk: number) => Promise<Buffer>): Chd => ({
    tags,
    sector,
    async read(start, length) {
      const parts: Buffer[] = [];
      const first = Math.floor(start / hunk);
      for (let i = first; i * hunk < start + length && i < hunks; i++) {
        parts.push(await readHunk(i));
      }
      const from = start - first * hunk;
      return Buffer.concat(parts).subarray(from, from + length);
    },
  });
  if (methods[0] === '\0\0\0\0') {
    const places = await take(map, hunks * 4);
    return discOf((i) => take(places.readUInt32BE(i * 4) * hunk, hunk));
  }

  const info = await take(map, 16);
  const bits = new Bits(await take(map + 16, info.readUInt32BE(0)));
  const kinds: number[] = [];
  const next = huffman(bits);
  while (kinds.length < hunks) {
    const kind = next();
    const last = kinds.at(-1) ?? 0;
    if (kind === RLE_SMALL) kinds.push(...Array<number>(3 + next()).fill(last));
    else if (kind === RLE_LARGE) {
      const times = 19 + next() * 16;
      kinds.push(...Array<number>(times + next()).fill(last));
    } else kinds.push(kind);
  }
  const [lengthBits, sameBits] = [info[12], info[13]];
  const places: { kind: number; at: number; length: number }[] = [];
  let free = info.readUIntBE(4, 6);
  let repeated = 0;

  /** Finds a hunk, whose place depends on all the ones before. */
  const placeOf = (wanted: number): (typeof places)[number] => {
    while (places.length <= wanted) {
      const kind = kinds[places.length];
      if (kind === SAME || kind === SAME_AGAIN || kind === SAME_NEXT) {
        if (kind === SAME) repeated = bits.read(sameBits);
        else if (kind === SAME_NEXT) repeated++;
        places.push({ kind: SAME, at: repeated, length: 0 });
        continue;
      }
      if (kind > PLAIN) throw new Error('unknown part in a CHD');
      const length = kind === PLAIN ? hunk : bits.read(lengthBits);
      bits.read(16);
      places.push({ kind, at: free, length });
      free += length;
    }
    return places[wanted];
  };
  const readHunk = async (wanted: number): Promise<Buffer> => {
    const { kind, at, length } = placeOf(wanted);
    if (kind === SAME) return readHunk(at);
    const data = await take(at, length);
    if (kind === PLAIN) return data;
    const method = methods[kind];
    return method.startsWith('cd') ? unpackCd(method, data, hunk) : unpack(method, data, hunk);
  };

  return discOf(readHunk);
}
