import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { joinDiscs } from './discs.ts';
import { identify, identifyImage, identifyZip, type Identity } from './identify.ts';
import { consoleOf, isImage } from './images.ts';
import type { Rom, Store } from './store.ts';
import { SYSTEMS } from './systems.ts';
import { zipNames } from './zip.ts';

const EXTENSIONS = new Set(['.zip', ...SYSTEMS.flatMap((s) => s.extensions)]);

const listFiles = (dir: string): Promise<Dirent[]> =>
  readdir(dir, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });

/** What a file is. Only the start of a disc is read, because of its size. */
async function identifyFile(path: string): Promise<Identity | null> {
  if (isImage(path)) return identifyImage(path, await consoleOf(path));
  if (extname(path).toLowerCase() === '.zip') {
    const disc = identifyZip(path, await zipNames(path));
    if (disc) return disc;
  }
  return identify(path, await readFile(path));
}

/** Finds every game under some folders. Files already known and unchanged are not read again. */
export async function scan(dirs: string[], store: Store): Promise<Rom[]> {
  const lists = await Promise.all(dirs.map(listFiles));
  const roms = new Map<string, Rom>();
  for (const entry of lists.flat()) {
    if (entry.name.startsWith('.') || !EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
    const path = join(entry.parentPath, entry.name);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) continue;
    if (!store.rom(path, info.size, info.mtimeMs)) {
      let identity: Identity | null = null;
      try {
        identity = await identifyFile(path);
      } catch (error) {
        console.error(`Could not read ${path}:`, error);
      }
      store.saveRom(path, info.size, info.mtimeMs, identity);
    }
    const rom = store.rom(path, info.size, info.mtimeMs);
    if (rom?.system) roms.set(path, { ...rom, system: rom.system });
  }
  const isDisc = (rom: Rom): boolean =>
    SYSTEMS.some((s) => s.discs && !s.opensFile && s.id === rom.system);
  const { discs = [], others = [] } = Object.groupBy(roms.values(), (rom) =>
    isDisc(rom) ? 'discs' : 'others',
  );
  return [...joinDiscs(discs), ...others].sort(
    (a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path),
  );
}

/** Leaves the region only in games that are also there from another one, to tell them apart. */
export function tellRegions<T extends { system: string; title: string; region: string }>(
  games: T[],
): T[] {
  const regions = new Map<string, Set<string>>();
  const key = ({ system, title }: T): string => `${system} ${title}`;
  for (const game of games) {
    regions.set(key(game), (regions.get(key(game)) ?? new Set()).add(game.region));
  }
  return games.map((game) => (regions.get(key(game))!.size > 1 ? game : { ...game, region: '' }));
}
