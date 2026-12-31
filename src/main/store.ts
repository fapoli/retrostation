import { relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Identity } from './identify.ts';
import type { Entry } from './launchbox.ts';

export interface Rom extends Identity {
  path: string;
  size: number;
  mtime: number;
  lastPlayed: number | null;
  /** The files of its discs in order, when it comes on discs. */
  discs?: string[];
}

/** The local library database. */
export class Store {
  private db: DatabaseSync;
  private root: string;
  /** Whose play dates are read and saved. The first player has none of these. */
  player = '';

  constructor(file: string, root = '/') {
    this.root = root;
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS roms (
        path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime REAL NOT NULL,
        system TEXT, title TEXT, region TEXT, last_played INTEGER
      );
      CREATE TABLE IF NOT EXISTS entries (platform TEXT NOT NULL, json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS entries_platform ON entries (platform);
      CREATE TABLE IF NOT EXISTS plays (
        player TEXT NOT NULL, path TEXT NOT NULL, last_played INTEGER NOT NULL,
        PRIMARY KEY (player, path)
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      DROP TABLE IF EXISTS metadata;
    `);
  }

  /** How a file is saved: from the project's folder when it is inside, so it can be moved,
   * also to a system that writes paths differently. */
  private key(path: string): string {
    const inside = relative(this.root, path);
    return inside.startsWith('..') ? path : inside.replaceAll(sep, '/');
  }

  /** The saved row for a file, unless the file changed since. A null system means "not a game". */
  rom(
    path: string,
    size: number,
    mtime: number,
  ): (Omit<Rom, 'system'> & { system: string | null }) | null {
    const row = this.db
      .prepare('SELECT * FROM roms WHERE path = ? AND size = ? AND mtime = ?')
      .get(this.key(path), size, mtime);
    if (!row) return null;
    return {
      path,
      size,
      mtime,
      system: row.system as string | null,
      title: (row.title as string | null) ?? '',
      region: (row.region as string | null) ?? '',
      lastPlayed: this.lastPlayed(path, row.last_played as number | null),
    };
  }

  saveRom(path: string, size: number, mtime: number, identity: Identity | null): void {
    this.db
      .prepare(
        `INSERT INTO roms (path, size, mtime, system, title, region) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime,
           system = excluded.system, title = excluded.title, region = excluded.region`,
      )
      .run(
        this.key(path),
        size,
        mtime,
        identity?.system ?? null,
        identity?.title ?? null,
        identity?.region ?? null,
      );
  }

  private lastPlayed(path: string, first: number | null): number | null {
    if (!this.player) return first;
    const row = this.db
      .prepare('SELECT last_played FROM plays WHERE player = ? AND path = ?')
      .get(this.player, this.key(path));
    return (row?.last_played as number | undefined) ?? null;
  }

  /** When the current player last played each of some games, without the ones never played. */
  plays(games: Pick<Rom, 'path' | 'discs'>[]): Record<string, number> {
    const rows = this.player
      ? this.db.prepare('SELECT path, last_played FROM plays WHERE player = ?').all(this.player)
      : this.db.prepare('SELECT path, last_played FROM roms WHERE last_played IS NOT NULL').all();
    if (rows.length === 0) return {};
    const saved = new Map(rows.map((row) => [row.path as string, row.last_played as number]));
    const last = ({ path, discs = [path] }: Pick<Rom, 'path' | 'discs'>): number =>
      Math.max(...discs.map((disc) => saved.get(this.key(disc)) ?? 0));
    return Object.fromEntries(
      games.map((game) => [game.path, last(game)] as const).filter(([, when]) => when > 0),
    );
  }

  markPlayed(path: string, when: number): void {
    if (this.player) {
      this.db
        .prepare('INSERT OR REPLACE INTO plays (player, path, last_played) VALUES (?, ?, ?)')
        .run(this.player, this.key(path), when);
      return;
    }
    this.db.prepare('UPDATE roms SET last_played = ? WHERE path = ?').run(when, this.key(path));
  }

  /** Forgets when a player played each game. */
  forgetPlays(player: string): void {
    if (!player) this.db.exec('UPDATE roms SET last_played = NULL');
    this.db.prepare('DELETE FROM plays WHERE player = ?').run(player);
  }

  setting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return (row?.value as string | undefined) ?? null;
  }

  saveSetting(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  }

  /** Forgets the files that were not games, for when there are more consoles to look for. */
  forgetUnknown(): void {
    this.db.exec('UPDATE roms SET mtime = -1 WHERE system IS NULL');
  }

  entries(platform: string): Entry[] {
    const rows = this.db.prepare('SELECT json FROM entries WHERE platform = ?').all(platform);
    return rows.map((row) => JSON.parse(row.json as string) as Entry);
  }

  /** Replaces the whole game database. */
  replaceEntries(entries: Entry[]): void {
    const insert = this.db.prepare('INSERT INTO entries (platform, json) VALUES (?, ?)');
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM entries');
      for (const entry of entries) insert.run(entry.platform, JSON.stringify(entry));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
