import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { Rom } from './store.ts';
import { unpack } from './unpack.ts';

const DISC = /\s*\((?:Disc|Disk|CD) (\w+)[^)]*\)/i;

const nameOf = (path: string): string => basename(path, extname(path));

/** The name of a game without the disc number, which is the same for all its discs. */
export const gameOf = (path: string): string => nameOf(path).replace(DISC, '');

/** Joins the discs of each game into one game, with its files in order. */
export function joinDiscs(roms: Rom[]): Rom[] {
  const games = Map.groupBy(roms, (rom) => `${rom.system}/${gameOf(rom.path)}`);
  return [...games.values()].map((files) => {
    const discs = new Map<string, string>();
    for (const { path } of files) {
      const number = DISC.exec(basename(path))?.[1] ?? '';
      if (!discs.has(number)) discs.set(number, path);
    }
    const paths = [...discs.keys()]
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((number) => discs.get(number)!);
    const lastPlayed = Math.max(...files.map((rom) => rom.lastPlayed ?? 0)) || null;
    return { ...files.find((rom) => rom.path === paths[0])!, discs: paths, lastPlayed };
  });
}

/** Unpacks a zipped disc the first time, and returns the file that the emulator opens. */
async function openDisc(path: string, dir: string): Promise<string> {
  if (extname(path).toLowerCase() !== '.zip') return path;
  const folder = join(dir, nameOf(path));
  if (!existsSync(folder)) {
    const part = `${folder}.part`;
    await rm(part, { recursive: true, force: true });
    await mkdir(part, { recursive: true });
    await unpack(path, part);
    await rename(part, folder);
  }
  const files = await readdir(folder, { recursive: true });
  const disc = files.find((name) => /\.(cue|chd|iso)$/i.test(name));
  if (!disc) throw new Error(`There is no disc in ${basename(path)}.`);
  return join(folder, disc);
}

/** Whether some disc of a game has to be unpacked before playing. */
export const needsUnpacking = (discs: string[], dir: string): boolean =>
  discs.some(
    (path) => extname(path).toLowerCase() === '.zip' && !existsSync(join(dir, nameOf(path))),
  );

/**
 * Writes the playlist with the discs of a game, which is what the emulator opens to change them.
 * It is named after the game, so the saved games are the same for all the discs.
 */
export async function writePlaylist(discs: string[], dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const files: string[] = [];
  for (const path of discs) files.push(await openDisc(path, dir));
  const playlist = join(dir, `${gameOf(discs[0])}.m3u`);
  await writeFile(playlist, `${files.join('\n')}\n`);
  return playlist;
}
