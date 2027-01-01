import { execFile, spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** The same as in console-screen.sh. */
const USUAL = 50;
/** How long to wait before following again, in milliseconds. */
const AGAIN = 2000;

/** The volume in a file, or the usual one when there is none. */
export function volumeIn(text: string): number {
  const volume = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(volume) ? Math.min(100, Math.max(0, Math.round(volume))) : USUAL;
}

/** The headphones that are plugged in. Their volume is kept in a file that console-screen.sh reads. */
export class Headphones {
  private readonly script: string;
  private readonly file: string;
  private wanted: number | null = null;
  private saving = false;

  constructor(root: string, data: string) {
    this.script = join(root, 'scripts/sound.py');
    this.file = join(data, 'headphones');
  }

  /** The number of their output, or null when there are none. */
  private async output(): Promise<string | null> {
    const { stdout } = await run('python3', [this.script]);
    const [kind, id] = stdout.trim().split(' ');
    return kind === 'headphones' ? id : null;
  }

  /** How loud they are, from 0 to 100, or null when there are none. */
  async volume(): Promise<number | null> {
    if ((await this.output()) === null) return null;
    return this.wanted ?? volumeIn(await readFile(this.file, 'utf8').catch(() => ''));
  }

  /** Changes their volume. Of many changes in a row, only the last one that is waiting is made. */
  async change(volume: number): Promise<void> {
    this.wanted = volumeIn(String(volume));
    if (this.saving) return;
    this.saving = true;
    try {
      const id = await this.output();
      while (this.wanted !== null) {
        const now: number = this.wanted;
        await writeFile(this.file, `${now}\n`);
        if (id) await run('wpctl', ['set-volume', id, String(now / 100)]);
        if (this.wanted === now) this.wanted = null;
      }
    } finally {
      this.wanted = null;
      this.saving = false;
    }
  }

  /** Tells each time headphones are plugged in or out. */
  follow(changed: () => void): void {
    const args = [this.script, '--follow', 'echo', 'changed'];
    const child = spawn('python3', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const stop = (): void => void child.kill();
    process.once('exit', stop);
    child.on('error', (error) => console.error(error));
    child.on('close', () => {
      process.off('exit', stop);
      setTimeout(() => this.follow(changed), AGAIN);
    });
    createInterface({ input: child.stdout }).on('line', changed);
  }
}
