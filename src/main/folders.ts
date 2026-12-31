import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Written when the app is installed, with the path of the project it was built from. */
const HOME = join(__dirname, 'home');

/** The project's folder. Everything the app needs or saves is inside it. */
export const ROOT =
  process.env.RETROSTATION_HOME ??
  (existsSync(HOME) ? readFileSync(HOME, 'utf8') : join(__dirname, '..'));
export const ROMS = join(ROOT, 'roms');
/** Where the BIOS of the consoles are left, for the ones that need them. */
export const BIOS = join(ROOT, 'bios');
export const DATA = join(ROOT, 'data');
/** The files that come with the app. */
export const RESOURCES = join(__dirname, 'resources');
