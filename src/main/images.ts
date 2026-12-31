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

/** The console of a disc in a cue sheet, by the file of its first track with data. */
async function consoleOfCue(path: string): Promise<string | null> {
  const sheet = await readFile(path, 'utf8');
  const name = /FILE\s+(?:"([^"]+)"|(\S+))\s+BINARY\s+TRACK\s+\d+\s+MODE\d\/(\d+)/i.exec(sheet);
  if (!name) return null;
  const file = await open(join(dirname(path), name[1] ?? name[2]));
  try {
    return await consoleOfDisc(sectorsOf(file, Number(name[3])));
  } finally {
    await file.close();
  }
}

/** The console of a disc image, by its contents. Null when it is from none that is known. */
export async function consoleOf(path: string): Promise<string | null> {
  if (typeOf(path) === '.cue') return consoleOfCue(path);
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
    const isPacked = head.toString('latin1', 0, 4) === CSO_MARK;
    return await consoleOfDisc(isPacked ? packedSectors(file, head) : sectorsOf(file, 2048));
  } finally {
    await file.close();
  }
}
