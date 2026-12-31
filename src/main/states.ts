import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The letters and digits of a name, as the same emulator is `genesis_plus_gx` and `Genesis Plus GX`. */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** When the moment saved by the player was saved. Null when there is none. */
export function savedAt({ dir, core, name }: Record<'dir' | 'core' | 'name', string>) {
  try {
    const folder = readdirSync(dir).find((folder) => plain(folder) === plain(core));
    return folder ? statSync(join(dir, folder, `${name}.state`)).mtimeMs : null;
  } catch {
    return null;
  }
}
