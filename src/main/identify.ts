import { extname, basename } from 'node:path';
import { crc32 } from 'node:zlib';
import { unzipSync } from 'fflate';
import { gameOf } from './discs.ts';
import { SYSTEMS, type System } from './systems.ts';

export interface Identity {
  system: string;
  title: string;
  region: string;
}

const systemFor = (file: string): System | undefined =>
  SYSTEMS.find((s) => s.extensions.includes(extname(file).toLowerCase()));

/** The name of a file, without the number that some collections put first, like "0907 - ". */
const nameOf = (file: string): string =>
  basename(file, extname(file)).replace(/^\d{4} - (?=.)/, '');

/** Turns "Legend of Zelda, The - A Link to the Past (USA)" into a title and a region. */
export function parseName(name: string): { title: string; region: string } {
  const region = /\(([^)]*)\)/.exec(name)?.[1] ?? '';
  const title = name
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .replace(/ ~ .*/, '')
    .replace(/_/g, ' ')
    .replace(/^(.+?), (The|A|An)\b/, '$2 $1')
    .replace(/ - /g, ': ')
    .replace(/\s+/g, ' ')
    .trim();
  return { title: title || name, region };
}

/** The title that the name of a file gives. */
export const titleOf = (file: string): string => parseName(nameOf(file)).title;

/** Works out what a ROM is from its contents, or from its file name when the dump is unknown. */
export function identify(path: string, contents: Uint8Array): Identity | null {
  let file = basename(path);
  let rom = contents;
  if (extname(path).toLowerCase() === '.zip') {
    const entries = Object.entries(
      unzipSync(contents, {
        filter: ({ name }) => {
          const system = systemFor(name);
          return system !== undefined && !system.discs;
        },
      }),
    );
    if (entries.length === 0) return null;
    [file, rom] = entries[0];
  }
  const system = systemFor(file);
  if (!system || system.discs) return null;
  const crc = crc32(system.clean?.(rom) ?? rom)
    .toString(16)
    .padStart(8, '0');
  const name = system.names[crc] ?? nameOf(file);
  return { system: system.id, ...parseName(name) };
}

/** What a zipped disc is. They are all from the PlayStation, as what is inside can't be seen. */
export const identifyZip = (path: string, files: string[]): Identity | null =>
  files.some((file) => /\.(cue|chd)$/i.test(file)) ? identifyImage(path, 'psx') : null;

/** What a disc image is, given the console it is for. */
export const identifyImage = (path: string, system: string | null): Identity | null =>
  system ? { system, ...parseName(gameOf(path)) } : null;
