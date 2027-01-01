import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { regionOf, type Region } from './images.ts';

interface Kind {
  /** Where its emulator looks for it. */
  folder: string;
  /** The name that its emulator expects, or null when the file is something else. */
  nameOf(contents: Buffer, name: string): string | null;
}

/** A BIOS whose emulator expects exact names, told by its MD5 or by already having the name. */
const named = (folder: string, files: Record<string, string>): Kind => ({
  folder,
  nameOf: (contents, name) =>
    files[createHash('md5').update(contents).digest('hex')] ??
    Object.values(files).find((file) => file.toLowerCase() === name) ??
    null,
});

const MB = 1024 * 1024;

/** The BIOS of the PlayStation by the letter of its region, which only the Japanese may not have. */
const PLAYSTATION: Record<string, string> = {
  A: 'scph5501.bin',
  E: 'scph5502.bin',
  J: 'scph5500.bin',
};
const VERSION = /System ROM Version \d\.\d \d\d\/\d\d\/\d\d ([AEJ])/;
const BIGGEST = 16 * MB;

/** The BIOS that are recognized, by the id of the console. */
const KINDS: Record<string, Kind> = {
  ps2: {
    folder: 'pcsx2/bios',
    nameOf: (file, name) =>
      file.length >= 4 * MB && file.subarray(0, MB).includes('ROMDIR') ? name : null,
  },
  psx: {
    folder: '',
    nameOf: (file) =>
      file.length === MB / 2 && file.includes('Sony Computer Entertainment')
        ? PLAYSTATION[VERSION.exec(file.toString('latin1'))?.[1] ?? 'J']
        : null,
  },
  segacd: named('', {
    '2efd74e3232ff260e371b99f84024f7f': 'bios_CD_U.bin',
    e66fa1dc5820d254611fdcdba0662372: 'bios_CD_E.bin',
    '278a9397d192149e84e820ac621a8edd': 'bios_CD_J.bin',
  }),
  saturn: named('', {
    '85ec9ca47d8f6807718151cbcca8b964': 'sega_101.bin',
    '3240872c70984b6cbfda1586cab68dbe': 'mpr-17933.bin',
  }),
  dreamcast: named('dc', { e10c53c2f8b90bab96ead2d368858623: 'dc_boot.bin' }),
};

/** The consoles that can't play without their BIOS. */
const NEEDED = new Set(['ps2', 'segacd', 'saturn']);

/** The BIOS of each region, for the consoles whose emulator has one for each. */
const REGIONS: Record<string, Record<Region, string>> = {
  segacd: { American: 'bios_CD_U.bin', European: 'bios_CD_E.bin', Japanese: 'bios_CD_J.bin' },
  saturn: { American: 'mpr-17933.bin', European: 'mpr-17933.bin', Japanese: 'sega_101.bin' },
};

/** Which files in the folder of the emulators are copies. */
const LIST = 'copies.json';

/** Gives the emulators a copy of each BIOS in a folder, and takes back those no longer there. */
export async function shareBios(from: string, to: string): Promise<void> {
  await Promise.all([from, to].map((dir) => mkdir(dir, { recursive: true })));
  const list = join(to, LIST);
  const before = existsSync(list) ? (JSON.parse(await readFile(list, 'utf8')) as string[]) : [];
  const copies: string[] = [];
  for (const entry of await readdir(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const path = join(entry.parentPath, entry.name);
    if ((await stat(path)).size > BIGGEST) continue;
    const contents = await readFile(path);
    const name = basename(path).toLowerCase();
    const kind = Object.values(KINDS).find(({ nameOf }) => nameOf(contents, name));
    if (!kind) continue;
    const copy = join(kind.folder, kind.nameOf(contents, name)!);
    await mkdir(dirname(join(to, copy)), { recursive: true });
    await copyFile(path, join(to, copy));
    copies.push(copy);
  }
  for (const copy of before) if (!copies.includes(copy)) await rm(join(to, copy), { force: true });
  await writeFile(list, JSON.stringify(copies));
}

/** Whether a console has the BIOS it needs, or needs none. */
export async function hasBios(system: string, dir: string): Promise<boolean> {
  if (!NEEDED.has(system)) return true;
  const { folder, nameOf } = KINDS[system];
  const names = await readdir(join(dir, folder)).catch(() => []);
  for (const name of names) {
    const path = join(dir, folder, name);
    const about = await stat(path);
    if (!about.isFile() || about.size > BIGGEST) continue;
    if (nameOf(await readFile(path), name.toLowerCase())) return true;
  }
  return false;
}

/** What a game is missing to play, like "Japanese BIOS", or null when it is missing nothing. */
export async function missingBios(
  system: string,
  dir: string,
  disc: string,
): Promise<string | null> {
  const files = REGIONS[system];
  const region = files ? await regionOf(disc).catch(() => null) : null;
  if (region) return existsSync(join(dir, files[region])) ? null : `${region} BIOS`;
  return (await hasBios(system, dir)) ? null : 'BIOS';
}
