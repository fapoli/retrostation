import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Sync, SyncCode, SyncedGame } from '../shared.ts';
import { Cloud, type GameOfSave, type Known } from './cloud.ts';
import { connect, Disconnected, Drive, Refused, type Google } from './drive.ts';
import { folderOf } from './players.ts';

/** What is kept of the cloud saves of a player. */
interface Kept {
  /** What keeps their Google account connected. */
  key: string;
  known: Record<string, Known>;
}

/** How soon to try again when it can't sync, in milliseconds. */
const AGAIN = 5 * 60_000;
/** The longest that opening a game waits for a newer save, in milliseconds. */
const BEFORE_GAME = 4000;
const UNREACHABLE = 'Google Drive can’t be reached now.';
/** The first player has no id. */
const nameOf = (player: string): string => `${player || 'first'}.json`;

interface Listener {
  changed: (sync: Sync) => void;
  /** Called when an account stops being connected by itself. */
  lost: () => void;
  gameOf: (key: string) => Promise<GameOfSave | null>;
  /** Called after a save from the cloud is put in the folder of a player. */
  brought: (folder: string, key: string) => Promise<void>;
}

/** The cloud saves of everyone who plays here. Only the ones of the current player sync. */
export class Clouds {
  private readonly google: Google;
  private readonly data: string;
  private readonly dir: string;
  private readonly listener: Listener;
  private player: string | null = null;
  private cloud: Cloud | null = null;
  private asking: AbortController | null = null;
  private retry: NodeJS.Timeout | undefined;

  constructor(google: Google, data: string, listener: Listener) {
    this.google = google;
    this.data = data;
    this.dir = join(data, 'cloud');
    this.listener = listener;
  }

  get syncing(): boolean {
    return this.cloud?.syncing ?? false;
  }

  state(): Sync {
    return { connected: this.cloud !== null, syncing: this.syncing };
  }

  players(): string[] {
    if (!existsSync(this.dir)) return [];
    const ids = readdirSync(this.dir).filter((name) => name.endsWith('.json'));
    return ids.map((name) => (name === nameOf('') ? '' : name.slice(0, -5)));
  }

  /** Changes to the saves of a player. */
  use(player: string): void {
    this.cancel();
    if (player === this.player) return void this.sync();
    this.player = player;
    const path = join(this.dir, nameOf(player));
    this.open(existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Kept) : null);
    this.listener.changed(this.state());
  }

  /** Forgets the account of a player who is deleted. The saves stay in it. */
  async forget(player: string): Promise<void> {
    if (player === this.player) {
      this.open(null);
      this.player = null;
    }
    await rm(join(this.dir, nameOf(player)), { force: true });
  }

  /** Asks for a code, and goes on when it is accepted. Returns what went wrong if there is none. */
  connect(): Promise<SyncCode | string> {
    this.cancel();
    const asking = new AbortController();
    this.asking = asking;
    const { player } = this;
    return new Promise((resolve) => {
      let hasCode = false;
      const onCode = (code: SyncCode): void => {
        hasCode = true;
        resolve(code);
      };
      connect(this.google, asking.signal, onCode)
        .then(async (key) => {
          if (asking.signal.aborted || player === null || player !== this.player) return;
          const kept = { key, known: {} };
          await this.keep(player, kept);
          this.open(kept);
          this.listener.changed(this.state());
        })
        .catch((error: Error) => {
          if (asking.signal.aborted) return resolve('');
          console.error(error);
          const problem = error instanceof Refused ? error.message : UNREACHABLE;
          if (hasCode) this.listener.changed({ ...this.state(), problem });
          else resolve(problem);
        });
    });
  }

  cancel(): void {
    this.asking?.abort();
  }

  /** Stops syncing the saves of the player, which stay here and in the cloud. */
  async disconnect(): Promise<void> {
    const { player } = this;
    if (player === null) return;
    this.open(null);
    await rm(join(this.dir, nameOf(player)), { force: true });
    this.listener.changed(this.state());
  }

  games(): SyncedGame[] {
    return this.cloud?.games() ?? [];
  }

  /** Syncs one game now. Returns what went wrong, if anything. */
  async syncGame(id: string): Promise<string | null> {
    const { cloud } = this;
    const isApart = this.games().some((game) => game.id === id && game.apart);
    return this.attempt(async () => (isApart ? cloud?.replace(id) : cloud?.sync()));
  }

  async delete(id: string): Promise<string | null> {
    return this.attempt(async () => this.cloud?.delete(id));
  }

  /** Syncs in the background, and tries again later when it can't. */
  sync(): void {
    const { cloud } = this;
    clearTimeout(this.retry);
    cloud?.sync().catch(async (error: Error) => {
      console.error(error.message);
      if (cloud !== this.cloud) return;
      if (!(error instanceof Disconnected)) {
        this.retry = setTimeout(() => this.sync(), AGAIN);
        return;
      }
      await this.disconnect();
      this.listener.lost();
    });
  }

  /** Gets a newer save before a game opens, if there is one, and then leaves the saves alone. */
  async beforeGame(): Promise<void> {
    const { cloud } = this;
    if (!cloud) return;
    clearTimeout(this.retry);
    await Promise.race([cloud.sync().catch(() => {}), sleep(BEFORE_GAME)]);
    await cloud.pause();
  }

  /** Uploads what a game saved. */
  async afterGame(game: GameOfSave, since: number): Promise<void> {
    this.cloud?.resume();
    await this.cloud?.note(game, since);
    this.sync();
  }

  private async attempt(work: () => Promise<void>): Promise<string | null> {
    try {
      await work();
      return null;
    } catch (error) {
      console.error(error);
      return UNREACHABLE;
    }
  }

  private open(kept: Kept | null): void {
    clearTimeout(this.retry);
    const { player } = this;
    if (!kept || player === null) {
      this.cloud = null;
      return;
    }
    const { key, known } = kept;
    const cloud: Cloud = new Cloud(
      join(folderOf(this.data, player), 'saves'),
      new Drive(this.google, key),
      known,
      async () => {
        if (this.cloud === cloud) await this.keep(player, { key, known });
      },
      this.listener.gameOf,
      () => cloud === this.cloud && this.listener.changed(this.state()),
      (key) => this.listener.brought(folderOf(this.data, player), key),
    );
    this.cloud = cloud;
    this.sync();
  }

  private async keep(player: string, kept: Kept): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const path = join(this.dir, nameOf(player));
    await writeFile(`${path}.new`, JSON.stringify(kept), { mode: 0o600 });
    await chmod(`${path}.new`, 0o600);
    await rename(`${path}.new`, path);
  }
}
