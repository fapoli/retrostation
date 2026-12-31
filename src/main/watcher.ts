import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

/** Whether watching a folder includes everything inside it. */
const RECURSIVE = process.platform !== 'linux';

/** How long after a change the files count as being copied, in milliseconds. */
const BUSY = 120_000;

/** A folder and, where each one needs its own watcher, all the folders inside it. */
async function foldersOf(dir: string): Promise<string[]> {
  if (RECURSIVE) return [dir];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const inside = entries.filter((entry) => entry.isDirectory());
  return [dir, ...inside.map((entry) => join(entry.parentPath, entry.name))];
}

/** Tells when the files in some folders have changed, once they have been still for a moment. */
export class Watcher {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly onChange: () => void;
  private readonly wait: number;
  private timer: NodeJS.Timeout | undefined;
  private pending = false;
  private last = Number.NEGATIVE_INFINITY;
  private paused = false;
  /** Whether some folder could not be watched. */
  private blind = false;

  constructor(onChange: () => void, wait = 5000) {
    this.onChange = onChange;
    this.wait = wait;
  }

  /** Watches these folders, and stops watching any others. */
  async follow(dirs: string[]): Promise<void> {
    let blind = false;
    const found = new Set<string>();
    for (const dir of dirs) {
      try {
        for (const folder of await foldersOf(dir)) {
          const key = `${(await stat(folder)).ino} ${folder}`;
          found.add(key);
          if (!this.watchers.has(key)) this.watchers.set(key, this.open(key, folder));
        }
      } catch {
        blind = true;
      }
    }
    this.blind = blind;
    for (const key of this.watchers.keys()) if (!found.has(key)) this.close(key);
  }

  /** Keeps quiet about changes until resume. */
  pause(): void {
    this.paused = true;
    clearTimeout(this.timer);
  }

  /** Tells about what changed during the pause. Folders that can't be watched count as changed. */
  resume(): void {
    this.paused = false;
    if (this.pending || this.blind) this.changed();
  }

  stop(): void {
    clearTimeout(this.timer);
    for (const key of this.watchers.keys()) this.close(key);
  }

  private open(key: string, folder: string): FSWatcher {
    const watcher = watch(folder, { recursive: RECURSIVE }, (_, name) => {
      if (!name || !basename(name).startsWith('.')) this.changed();
    });
    return watcher.on('error', () => {
      this.close(key);
      this.blind = true;
      this.changed();
    });
  }

  private close(key: string): void {
    this.watchers.get(key)?.close();
    this.watchers.delete(key);
  }

  /** Whether files changed recently, for example because someone is copying games. */
  get busy(): boolean {
    return performance.now() - this.last < BUSY;
  }

  private changed(): void {
    this.pending = true;
    this.last = performance.now();
    clearTimeout(this.timer);
    if (this.paused) return;
    this.timer = setTimeout(() => {
      this.pending = false;
      this.onChange();
    }, this.wait);
  }
}
