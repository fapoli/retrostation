import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import type { SyncedGame } from '../shared.ts';
import { SYSTEMS } from './systems.ts';

/** The game of a save, and its console. */
export interface GameOfSave {
  title: string;
  system: string;
}

/** A save in the cloud. */
export interface RemoteSave {
  /** The file it is in. */
  file: string;
  /** Which save it is, the same on every console. */
  id: string;
  title: string;
  /** The console of its game, or nothing when it is not known. */
  system: string;
  /** Changes each time it is uploaded. */
  version: string;
  /** How many times it has been uploaded. */
  count: number;
  /** The versions that it continues, the last one first. */
  past: string;
  /** What tells its contents apart. */
  hash: string;
  /** When it was made. */
  at: number;
}

/** Where the saves are uploaded. */
export interface Remote {
  /** The saves that there are, the oldest files first. */
  list(): Promise<RemoteSave[]>;
  read(file: string): Promise<Uint8Array>;
  /** Uploads a save, over the one in a file if it is given. */
  write(save: Omit<RemoteSave, 'file'>, data: Uint8Array, file?: string): Promise<RemoteSave>;
  describe(file: string, game: GameOfSave): Promise<void>;
  remove(file: string): Promise<void>;
}

/** What is remembered of a save since it was synced the last time. */
export interface Known {
  title: string;
  system?: string;
  version: string;
  count: number;
  hash: string;
  at: number;
  /** Whether it stopped syncing, because it was also played on another console. */
  apart?: boolean;
  /** Whether its copy in the cloud was deleted. */
  deleted?: boolean;
}

/** The files of a save on this console. */
interface Local {
  key: string;
  files: string[];
  hash: string;
  at: number;
}

/** How many of the versions before are remembered. */
const PAST = 8;

/** The saves that are not a file with the name of the game, which are told by its code. */
const CODED: RegExp[] = [
  /^(dolphin-emu\/User\/GC)\/\w+\/Card \w\/\w+-(\w{4})-[^/]*\.gci$/,
  /^(dolphin-emu\/User\/Wii)\/title\/\w{8}\/(\w{8})\/data\/.+$/,
  /^(PPSSPP\/PSP\/SAVEDATA)\/([A-Z]{4}\d{5})[^/]*\/[^/]+$/,
  /^(.*Nintendo 3DS)\/\w+\/\w+\/title\/\w{8}\/(\w{8})\/data\/.+$/,
];
/** What the names of some files have after the one of the game: a port, or a cartridge. */
const NAMED = /^([^/]+\/[^/]+?)(?:\.[A-D][12]|_\d+[KM]bit_cart)?\.([^./]+)$/;
/** Files that change by only opening a game: the last disc used, and the clock of the Saturn. */
const NOT_SAVES = ['ldci', 'smpc'];
/** The second memory card of an emulator that is no longer used, shared by all the games. */
const OLD_CARD = 'PCSX-ReARMed/pcsx-card2';

/** Which save a file is part of, by its path in the folder of the saves. Null when it is no save. */
export function keyOf(path: string): string | null {
  if (path.includes('\\') || path.split('/').some((part) => part.startsWith('.'))) return null;
  for (const pattern of CODED) {
    const found = pattern.exec(path);
    if (found) return `${found[1]}/${found[2]}`;
  }
  const [, name, type] = NAMED.exec(path) ?? [];
  return !name || name === OLD_CARD || NOT_SAVES.includes(type) ? null : name;
}

/** Whether a save in the cloud continues the one that was synced here, or is from somewhere else. */
function continues(remote: RemoteSave, known: Known): boolean {
  const between = remote.count - known.count - 1;
  if (between < 0) return false;
  const past = remote.past.split(',');
  return between >= PAST || past[between] === known.version;
}

const digest = (text: string | Uint8Array): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 32);

export const idOf = (key: string): string => digest(key);

const nameOf = (system: string): string => SYSTEMS.find(({ id }) => id === system)?.name ?? '';

/** Keeps the saves of a player in the cloud. */
export class Cloud {
  private readonly dir: string;
  private readonly remote: Remote;
  private readonly known: Record<string, Known>;
  private readonly gameOf: (key: string) => Promise<GameOfSave | null>;
  private readonly keep: (known: Record<string, Known>) => Promise<void>;
  /** Called when it starts and stops syncing, and after each save. */
  private readonly stepped: () => void;
  /** Called after a save from the cloud is put in place here. */
  private readonly brought: (key: string) => Promise<void>;
  /** The games of the saves that only have a code, once they were played. */
  private readonly played = new Map<string, GameOfSave>();
  /** The saves uploaded since the last check. */
  private readonly uploaded = new Set<string>();
  private turn: Promise<unknown> = Promise.resolve();
  private paused = false;
  /** What is being written on this console. */
  private writing: Promise<void> = Promise.resolve();
  private busy = 0;

  /** Takes the folder with the saves, what is known of them, and how to remember it. */
  constructor(
    dir: string,
    remote: Remote,
    known: Record<string, Known>,
    keep: (known: Record<string, Known>) => Promise<void>,
    gameOf: (key: string) => Promise<GameOfSave | null> = async () => null,
    stepped: () => void = () => {},
    brought: (key: string) => Promise<void> = async () => {},
  ) {
    this.dir = dir;
    this.remote = remote;
    this.known = known;
    this.keep = keep;
    this.gameOf = gameOf;
    this.stepped = stepped;
    this.brought = brought;
  }

  get syncing(): boolean {
    return this.busy > 0;
  }

  /** The games with saves in the cloud, the last ones first. */
  games(): SyncedGame[] {
    return Object.entries(this.known)
      .filter(([, { deleted }]) => !deleted)
      .map(([id, { title, system = '', at, apart }]) => ({
        ...{ id, title, at, apart: Boolean(apart) },
        console: nameOf(system),
      }))
      .sort((a, b) => b.at - a.at);
  }

  /** Changes nothing on this console until resume, because a game is using the saves. */
  async pause(): Promise<void> {
    this.paused = true;
    await this.writing.catch(() => {});
  }

  resume(): void {
    this.paused = false;
  }

  /** Remembers which game made the saves since a moment, for the ones that only have a code. */
  async note(game: GameOfSave, since: number): Promise<void> {
    for (const [id, local] of await this.locals()) {
      if (local.at < since || (await this.gameOf(local.key))) continue;
      this.played.set(id, game);
      if (this.known[id]) Object.assign(this.known[id], game);
    }
  }

  /** Brings every save up to date, here and in the cloud. */
  sync(): Promise<void> {
    return this.inTurn(async () => {
      const [locals, remotes] = await Promise.all([this.locals(), this.remotes()]);
      const ids = new Set([...locals.keys(), ...remotes.keys(), ...Object.keys(this.known)]);
      const problems: unknown[] = [];
      for (const id of ids) {
        await this.syncOne(id, locals.get(id), remotes.get(id)).catch((error) =>
          problems.push(error),
        );
      }
      if (problems.length > 0) throw problems[0];
      if (this.uploaded.size > 0) await this.check();
    });
  }

  /** Puts the save in the cloud in place of the one here, and syncs it again from then on. */
  replace(id: string): Promise<void> {
    return this.inTurn(async () => {
      const remote = (await this.remotes()).get(id);
      if (remote) return this.download(remote, (await this.locals()).get(id));
      delete this.known[id];
    });
  }

  /** Deletes a save from the cloud. It goes back up when it changes here. */
  delete(id: string): Promise<void> {
    return this.inTurn(async () => {
      const remote = (await this.remotes()).get(id);
      if (remote) await this.remote.remove(remote.file);
      const local = (await this.locals()).get(id);
      if (local) this.known[id] = { ...this.known[id], hash: local.hash, deleted: true };
      else delete this.known[id];
      delete this.known[id]?.apart;
    });
  }

  /** Looks whether another console uploaded the same saves at the same time. */
  private async check(): Promise<void> {
    const remotes = await this.remotes();
    for (const id of this.uploaded) {
      const known = this.known[id];
      const remote = remotes.get(id);
      const isApart = known && remote && remote.version !== known.version;
      if (isApart && remote.hash !== known.hash) known.apart = true;
    }
    this.uploaded.clear();
  }

  private inTurn(work: () => Promise<void>): Promise<void> {
    this.busy++;
    this.stepped();
    const mine = this.turn.then(work).finally(async () => {
      this.busy--;
      this.stepped();
      await this.keep(this.known);
    });
    this.turn = mine.catch(() => {});
    return mine;
  }

  private async syncOne(id: string, local?: Local, remote?: RemoteSave): Promise<void> {
    const known = this.known[id];
    if (!remote) {
      if (!local) delete this.known[id];
      else if (!known || local.hash !== known.hash) await this.upload(id, local);
      else {
        known.deleted = true;
        delete known.apart;
      }
      return;
    }
    if (!local) return this.download(remote);
    if (local.hash === remote.hash) return this.remember(await this.described(remote, local.key));
    if (known?.apart) return;
    const isSame = known?.version === remote.version;
    if (isSame) return this.upload(id, local, remote);
    if (known && !known.deleted && local.hash === known.hash && continues(remote, known)) {
      return this.download(remote, local);
    }
    this.known[id] = {
      ...(known ?? { version: '', count: 0 }),
      ...{
        title: remote.title,
        system: remote.system,
        hash: local.hash,
        at: local.at,
        apart: true,
      },
    };
    delete this.known[id].deleted;
  }

  /** Completes what is said of a save that was uploaded without knowing its game. */
  private async described(remote: RemoteSave, key: string): Promise<RemoteSave> {
    const isNamed = remote.title !== basename(key);
    const found = await this.gameOf(key);
    if (!found) return remote;
    const game = { title: isNamed ? remote.title : found.title, system: found.system };
    if (game.title === remote.title && game.system === remote.system) return remote;
    await this.remote.describe(remote.file, game);
    return { ...remote, ...game };
  }

  private async upload(id: string, local: Local, over?: RemoteSave): Promise<void> {
    if (this.paused) return;
    const data = await this.pack(local);
    const known = this.known[id];
    const past = [over?.version, ...(over?.past.split(',') ?? [])].filter(Boolean).slice(0, PAST);
    const game = (await this.gameOf(local.key)) ?? this.played.get(id) ?? known ?? over;
    const { title, system = '' } = game ?? { title: basename(local.key) };
    const version = randomUUID().slice(0, 8);
    const { hash, at } = local;
    const count = (over?.count ?? 0) + 1;
    const save = { id, title, system, version, count, past: past.join(','), hash, at };
    this.remember(await this.remote.write(save, data, over?.file));
    this.uploaded.add(id);
  }

  private async download(remote: RemoteSave, local?: Local): Promise<void> {
    const files = Object.entries(unzipSync(await this.remote.read(remote.file)));
    const isRight = files.every(([path]) => idOf(keyOf(path) ?? '') === remote.id);
    if (!isRight || files.length === 0) throw new Error(`The save of ${remote.title} is damaged.`);
    if (this.paused) return;
    this.writing = this.unpack(files, new Date(remote.at), local?.files ?? []).then(() =>
      this.brought(keyOf(files[0][0])!),
    );
    await this.writing;
    this.remember(remote);
  }

  /** Puts files in place of the ones that a save had. */
  private async unpack(files: [string, Uint8Array][], time: Date, before: string[]) {
    const placeOf = (path: string): string => join(this.dir, ...path.split('/'));
    for (const [path, contents] of files) {
      const target = placeOf(path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(`${target}.new`, contents);
      await utimes(`${target}.new`, time, time);
    }
    for (const [path] of files) await rename(`${placeOf(path)}.new`, placeOf(path));
    const names = new Set(files.map(([path]) => path));
    for (const path of before) if (!names.has(path)) await rm(placeOf(path), { force: true });
  }

  private remember({ id, title, system, version, count, hash, at }: RemoteSave): void {
    this.known[id] = { title, system, version, count, hash, at };
    this.stepped();
  }

  private async remotes(): Promise<Map<string, RemoteSave>> {
    const list = await this.remote.list();
    const saves = list.reverse().filter(({ id }) => id !== idOf(OLD_CARD));
    return new Map(saves.map((save) => [save.id, save]));
  }

  private async pack({ files }: Local): Promise<Uint8Array> {
    const contents: Record<string, Uint8Array> = {};
    for (const path of files) contents[path] = await readFile(join(this.dir, ...path.split('/')));
    return zipSync(contents);
  }

  /** The saves on this console, by their id. */
  private async locals(): Promise<Map<string, Local>> {
    const groups = new Map<string, string[]>();
    const entries = await readdir(this.dir, { recursive: true, withFileTypes: true }).catch(
      () => [],
    );
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith('.new')) continue;
      const path = join(entry.parentPath, entry.name).slice(this.dir.length + 1);
      const name = path.split(sep).join('/');
      const key = keyOf(name);
      if (key) groups.set(key, [...(groups.get(key) ?? []), name]);
    }
    const locals = new Map<string, Local>();
    for (const [key, files] of groups) {
      files.sort();
      const parts: string[] = [];
      let at = 0;
      for (const name of files) {
        const path = join(this.dir, ...name.split('/'));
        parts.push(`${name}:${digest(await readFile(path))}`);
        at = Math.max(at, (await stat(path)).mtimeMs);
      }
      locals.set(idOf(key), { key, files, hash: digest(parts.join('\n')), at: Math.floor(at) });
    }
    return locals;
  }
}
