import { open, readFile, type FileHandle } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { openChd } from './chd.ts';

/** The files that several consoles share, which are told apart by what is inside. */
const SHARED = ['.iso', '.gcm', '.rvz', '.wbfs', '.chd', '.cue', '.cso'];

/** The files that only one console has. */
const ONLY: Record<string, string> = {
  '.gdi': 'dreamcast',
  '.cdi': 'dreamcast',
  '.3ds': '3ds',
  '.cci': '3ds',
  '.cxi': '3ds',
  '.zcci': '3ds',
  '.zcxi': '3ds',
};
const IMAGES = new Set([...SHARED, ...Object.keys(ONLY)]);

const typeOf = (path: string): string => extname(path).toLowerCase();

export const isImage = (path: string): boolean => IMAGES.has(typeOf(path));

/** Where a GameCube or Wii disc starts in each kind of file, by its first letters. */
const STARTS: Record<string, number> = { 'RVZ\u0001': 0x58, WBFS: 0x200 };
const WII = { at: 0x18, mark: 0x5d1c9ea3 };
const GAMECUBE = { at: 0x1c, mark: 0xc2339f3d };

/** The sectors of a disc, as they are in the file: with only their data or with more around it. */
type Sectors = (sector: number) => Promise<Buffer>;

/** What the first sector says in the discs of each console. */
const FIRST: Record<string, string> = {
  SEGADISCSYSTEM: 'segacd',
  'SEGA SEGASATURN': 'saturn',
  'SEGA SEGAKATANA': 'dreamcast',
};
/** The sector that describes the files of a disc, and how it starts. */
const INDEX = 16;
const INDEX_MARK = 'CD001';
/** Where the data of a sector starts, when it has more around it. */
const SECTOR_HEAD = 24;

/** The console of a disc, by its first sector or by the system that its files are for. */
async function consoleOfDisc(read: Sectors): Promise<string | null> {
  const first = (await read(0)).toString('latin1', 0, SECTOR_HEAD + 32);
  const found = Object.keys(FIRST).find((mark) => first.includes(mark));
  if (found) return FIRST[found];

  const index = await read(INDEX);
  const start = index.indexOf(INDEX_MARK) - 1;
  if (start < 0 || start > SECTOR_HEAD) return null;
  const system = index.toString('latin1', start + 8, start + 40).trim();
  if (system === 'PSP GAME') return 'psp';
  if (system !== 'PLAYSTATION') return null;
  const files = await read(index.readUInt32LE(start + 158));
  const name = files.indexOf('SYSTEM.CNF');
  if (name < 0) return 'psx';
  const settings = await read(files.readUInt32LE(name - 31));
  return settings.includes('BOOT2') ? 'ps2' : 'psx';
}

const sectorsOf =
  (file: FileHandle, size: number): Sectors =>
  async (sector) => {
    const bytes = Buffer.alloc(size);
    await file.read(bytes, 0, size, sector * size);
    return bytes;
  };

const CSO_MARK = 'CISO';
/** Where the list of blocks of a CSO file starts. */
const CSO_LIST = 24;

/** The sectors of a CSO file, where each one is packed, or not when it wouldn't take less. */
function packedSectors(file: FileHandle, head: Buffer): Sectors {
  const [size, shift] = [head.readUInt32LE(16), head[21]];
  const list = Buffer.alloc(8);
  return async (sector) => {
    await file.read(list, 0, list.length, CSO_LIST + sector * 4);
    const [start, end] = [0, 4].map((at) => (list.readUInt32LE(at) & 0x7fffffff) * 2 ** shift);
    const block = Buffer.alloc(Math.min(Math.max(end - start, 0), size * 2));
    await file.read(block, 0, block.length, start);
    return list[3] & 0x80 ? block.subarray(0, size) : inflateRawSync(block);
  };
}

/** Reads a disc in a cue sheet, from the file of its first track with data. */
async function readCue<T>(path: string, look: (read: Sectors) => Promise<T>): Promise<T | null> {
  const sheet = await readFile(path, 'utf8');
  const name = /FILE\s+(?:"([^"]+)"|(\S+))\s+BINARY\s+TRACK\s+\d+\s+MODE\d\/(\d+)/i.exec(sheet);
  if (!name) return null;
  const file = await open(join(dirname(path), name[1] ?? name[2]));
  try {
    return await look(sectorsOf(file, Number(name[3])));
  } finally {
    await file.close();
  }
}

/** The sectors of a disc image, or null when its file can't be read. */
async function sectorsIn(path: string, file: FileHandle): Promise<Sectors | null> {
  if (typeOf(path) === '.chd') {
    const chd = await openChd(file);
    return chd && ((sector) => chd.read(sector * chd.sector, chd.sector));
  }
  const head = Buffer.alloc(CSO_LIST);
  await file.read(head, 0, head.length, 0);
  const isPacked = head.toString('latin1', 0, 4) === CSO_MARK;
  return isPacked ? packedSectors(file, head) : sectorsOf(file, 2048);
}

/** The console of a disc image, by its contents. Null when it is from none that is known. */
export async function consoleOf(path: string): Promise<string | null> {
  if (typeOf(path) === '.cue') return readCue(path, consoleOfDisc);
  if (ONLY[typeOf(path)]) return ONLY[typeOf(path)];
  const file = await open(path);
  try {
    if (typeOf(path) === '.chd') {
      const chd = await openChd(file);
      if (!chd) return null;
      if (chd.tags.has('CHGD')) return 'dreamcast';
      return await consoleOfDisc((sector) => chd.read(sector * chd.sector, chd.sector));
    }
    const head = Buffer.alloc(0x400);
    await file.read(head, 0, head.length, 0);
    const start = STARTS[head.toString('latin1', 0, 4)] ?? 0;
    if (head.readUInt32BE(start + WII.at) === WII.mark) return 'wii';
    if (head.readUInt32BE(start + GAMECUBE.at) === GAMECUBE.mark) return 'gamecube';
    const read = await sectorsIn(path, file);
    return read && (await consoleOfDisc(read));
  } finally {
    await file.close();
  }
}

export type Region = 'Japanese' | 'American' | 'European';

/** The regions of a Saturn disc, by their letter. The first one that a disc has is used. */
const SATURN_REGIONS: [string, Region][] = [
  ['U', 'American'],
  ['J', 'Japanese'],
  ['K', 'European'],
  ['E', 'European'],
  ['B', 'American'],
  ['T', 'Japanese'],
  ['A', 'European'],
  ['L', 'American'],
];
const SATURN_REGIONS_AT = 0x40;
const SATURN_REGIONS_LENGTH = 16;
/** The byte of the start-up program of a Sega CD disc that changes with its region. */
const SEGA_CD_REGION_AT = 0x20b;
const SEGA_CD_REGIONS: Record<number, Region> = { 0xa1: 'Japanese', 0x64: 'European' };

/** The region of a disc by its first sector, chosen in the same way as its emulator does. */
async function regionOfDisc(read: Sectors): Promise<Region | null> {
  const sector = await read(0);
  const mark = Object.keys(FIRST).find((text) => sector.includes(text));
  if (!mark) return null;
  const start = sector.indexOf(mark);
  if (FIRST[mark] === 'segacd') {
    return SEGA_CD_REGIONS[sector[start + SEGA_CD_REGION_AT]] ?? 'American';
  }
  if (FIRST[mark] !== 'saturn') return null;
  const at = start + SATURN_REGIONS_AT;
  const letters = sector.toString('latin1', at, at + SATURN_REGIONS_LENGTH);
  return SATURN_REGIONS.find(([letter]) => letters.includes(letter))?.[1] ?? null;
}

/** The region of a Saturn or Sega CD disc image. Null when it can't be known. */
export async function regionOf(path: string): Promise<Region | null> {
  if (typeOf(path) === '.cue') return readCue(path, regionOfDisc);
  const file = await open(path);
  try {
    const read = await sectorsIn(path, file);
    return read && (await regionOfDisc(read));
  } finally {
    await file.close();
  }
}

/** Where the first sector that describes a PSP disc has its code, which goes on until a bar. */
const PSP_CODE_AT = 883;

/** The code of a GameCube, Wii or PSP disc, as it is in the names of its saves. */
export async function codeOf(path: string): Promise<string | null> {
  const file = await open(path);
  try {
    const head = Buffer.alloc(0x400);
    await file.read(head, 0, head.length, 0);
    const start = STARTS[head.toString('latin1', 0, 4)] ?? 0;
    const code = head.toString('latin1', start, start + 4);
    if (head.readUInt32BE(start + GAMECUBE.at) === GAMECUBE.mark) return code;
    if (head.readUInt32BE(start + WII.at) === WII.mark) return Buffer.from(code).toString('hex');
    const index = await (await sectorsIn(path, file))?.(INDEX);
    const at = index ? index.indexOf(INDEX_MARK) - 1 : -1;
    if (!index || at < 0) return null;
    const text = index.toString('latin1', at + PSP_CODE_AT, at + PSP_CODE_AT + 10);
    return /^[A-Z]{4}-\d{5}$/.test(text) ? text.replace('-', '') : null;
  } finally {
    await file.close();
  }
}
