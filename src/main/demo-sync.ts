import type { Sync, SyncCode, SyncedGame } from '../shared.ts';
import type { Rom } from './store.ts';
import { SYSTEMS } from './systems.ts';

const HOUR = 3_600_000;
/** How long the pretend phone takes to accept, in milliseconds. */
const ACCEPTS = 9000;
/** How long each pretend save takes to go up, in milliseconds. */
const UPLOAD = 350;
/** Every how many games there is one with saves. */
const PLAYED = 7;
/** A game that was also played on another console. */
const APART = 'The Legend of Zelda: A Link to the Past';

/** A pretend Google Drive for the demo. */
export class DemoSync {
  private player = '';
  private phone: NodeJS.Timeout | undefined;
  /** The games that were synced by hand, and the ones that were deleted. */
  private readonly synced = new Set<string>();
  private readonly deleted = new Set<string>();
  /** How many games went up, and whether there are more. */
  private up = Number.POSITIVE_INFINITY;
  private syncing = false;
  /** The first player is already connected. */
  private readonly connected = new Set(['']);
  private readonly changed: (sync: Sync) => void;

  constructor(changed: (sync: Sync) => void) {
    this.changed = changed;
  }

  use(player: string): void {
    this.cancel();
    this.player = player;
    this.changed(this.state());
  }

  state(): Sync {
    return { connected: this.connected.has(this.player), syncing: this.syncing };
  }

  players(): string[] {
    return [...this.connected];
  }

  async connect(): Promise<SyncCode> {
    await new Promise((resolve) => setTimeout(resolve, 900));
    this.cancel();
    this.phone = setTimeout(() => {
      this.connected.add(this.player);
      void this.upload();
    }, ACCEPTS);
    return { code: 'GQVQ-JKEC', address: 'https://www.google.com/device' };
  }

  private async upload(): Promise<void> {
    this.up = 0;
    this.syncing = true;
    for (let more = true; more; this.up++) {
      this.changed(this.state());
      await new Promise((resolve) => setTimeout(resolve, UPLOAD));
      more = this.up < this.count;
    }
    this.syncing = false;
    this.changed(this.state());
  }

  cancel(): void {
    clearTimeout(this.phone);
  }

  disconnect(): void {
    this.connected.delete(this.player);
    this.changed(this.state());
  }

  games(roms: Rom[]): SyncedGame[] {
    const games = this.all(roms);
    this.count = games.length;
    return games.slice(0, this.up);
  }

  private count = 0;

  private all(roms: Rom[]): SyncedGame[] {
    return roms
      .filter((rom, i) => i % PLAYED === 0 || rom.title === APART)
      .filter((rom) => !this.deleted.has(rom.path))
      .sort((a, b) => Number(b.title === APART) - Number(a.title === APART))
      .map((rom, i) => ({
        id: rom.path,
        title: rom.title,
        console: SYSTEMS.find(({ id }) => id === rom.system)!.name,
        at: Date.now() - (0.2 + i * i * 1.7) * HOUR,
        apart: rom.title === APART && !this.synced.has(rom.path),
      }));
  }

  async syncGame(path: string): Promise<null> {
    await new Promise((resolve) => setTimeout(resolve, 700));
    this.synced.add(path);
    return null;
  }

  async delete(path: string): Promise<null> {
    await new Promise((resolve) => setTimeout(resolve, 700));
    this.deleted.add(path);
    return null;
  }
}
