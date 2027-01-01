import { existsSync, readdirSync, statSync } from 'node:fs';
import { cp, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** The letters and digits of a name, as the same emulator is `genesis_plus_gx` and `Genesis Plus GX`. */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Where the moments of a game are saved, by console, and its name there. */
export interface States {
  dir: string;
  core: string;
  name: string;
}

/** The file of the moment saved by the player. Null when its console has none yet. */
function stateFile({ dir, core, name }: States): string | null {
  const folder = readdirSync(dir).find((folder) => plain(folder) === plain(core));
  return folder ? join(dir, folder, `${name}.state`) : null;
}

/** When the moment saved by the player was saved. Null when there is none. */
export function savedAt(states: States): number | null {
  try {
    const file = stateFile(states);
    return file ? statSync(file).mtimeMs : null;
  } catch {
    return null;
  }
}

/** What the name of a moment to open at has after the one of the game. */
const ENTRY = '.state0.entry';

/** The moment that a game was left at. Null when there is none. */
export function leftAt(states: States): string | null {
  const own = stateFile(states);
  return own && existsSync(`${own}0.entry`) ? `${own}0.entry` : null;
}

/** Deletes the moments that the games were left at, of every console or only of one. */
export async function forgetMoments(
  { dir, core }: { dir: string; core?: string },
  except: string | null = null,
): Promise<void> {
  for (const folder of await readdir(dir).catch(() => [])) {
    if (core !== undefined && plain(folder) !== plain(core)) continue;
    for (const name of await readdir(join(dir, folder)).catch(() => [])) {
      const path = join(dir, folder, name);
      if (name.endsWith(ENTRY) && path !== except) await rm(path, { force: true });
    }
  }
}

/** Puts back the moment of the player that was set aside, if there is one. */
export async function putBack(states: States): Promise<void> {
  const file = stateFile(states);
  if (file && existsSync(`${file}.kept`)) await rename(`${file}.kept`, file);
}

/**
 * Saves a moment that the game can open at, without losing the one of the player, as RetroArch
 * writes both in the same file. Returns its file, or null if it could not be saved.
 */
export async function takeMoment(
  states: States,
  save: () => Promise<boolean>,
): Promise<string | null> {
  const own = stateFile(states);
  if (own && existsSync(own)) {
    await cp(own, `${own}.copy`, { preserveTimestamps: true });
    await rename(`${own}.copy`, `${own}.kept`);
  }
  try {
    if (!(await save())) return null;
    const file = stateFile(states)!;
    await rename(file, `${file}0.entry`);
    return `${file}0.entry`;
  } finally {
    await putBack(states);
  }
}
