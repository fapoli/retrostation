import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';

export interface Config {
  /** More folders with games, besides roms. */
  romsDirs: string[];
  /** Whether games of consoles played on a TV get its scanlines and glow. */
  tvEffect: boolean;
  /** Minutes without touching anything before a console dims its picture. Never, if 0. */
  dimAfter: number;
  /** The same, before it goes to sleep. */
  sleepAfter: number;
  /** Commands that replace a system's default one, by system id. */
  commands: Record<string, string[]>;
}

const DEFAULTS: Config = {
  romsDirs: [],
  tvEffect: true,
  dimAfter: 1,
  sleepAfter: 5,
  commands: {},
};

/** Reads the config file, writing one with the defaults the first time. */
export function loadConfig(path: string): Config {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(DEFAULTS, null, 2) + '\n');
  }
  const saved = JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>;
  const config = { ...DEFAULTS, ...saved };
  const absolute = (dir: string): string => resolve(dir.replace(/^~(?=\/|$)/, homedir()));
  return { ...config, romsDirs: config.romsDirs.map(absolute) };
}
