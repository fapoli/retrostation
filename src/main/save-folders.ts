import { SYSTEMS } from './systems.ts';

/** The emulators whose folder has another name than their core, once both are simplified. */
const NAMES: Record<string, string> = {
  parallelps2: 'pcsx2',
  pcsxrearmed: 'swanstation',
  dolphinemu: 'dolphin',
  beetlesaturn: 'mednafensaturn',
  beetlevb: 'mednafenvb',
};

const simple = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The consoles whose games can have a save, by the folder of its emulator. */
export function systemsOf(key: string): string[] {
  const folder = simple(key.split('/')[0]);
  const core = NAMES[folder] ?? folder;
  return SYSTEMS.filter(({ command }) => {
    const used = /\{core:([^}]+)\}/.exec(command.join(' '))?.[1];
    return used !== undefined && simple(used) === core;
  }).map(({ id }) => id);
}
