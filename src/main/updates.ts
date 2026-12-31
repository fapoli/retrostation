import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isNewer } from './versions.ts';

const BRANCH = 'main';
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
/** How long GitHub can take to answer, and how long preparing a version can take. */
const ANSWER = 60_000;
const PREPARE = 30 * 60_000;

const run = async (cwd: string, timeout: number, program: string, ...args: string[]) =>
  (await promisify(execFile)(program, args, { cwd, timeout, env: ENV, maxBuffer: 1 << 26 })).stdout;

const git = async (root: string, ...args: string[]): Promise<string> =>
  (await run(root, ANSWER, 'git', ...args)).trim();

const versionIn = (file: string): string => (JSON.parse(file) as { version: string }).version;

/** The packages that a version needs, whatever its own number is. */
async function packagesIn(dir: string): Promise<string> {
  const list = JSON.parse(await readFile(join(dir, 'package-lock.json'), 'utf8')) as {
    version?: string;
    packages: Record<string, { version?: string }>;
  };
  delete list.version;
  delete list.packages['']?.version;
  return JSON.stringify(list);
}

/** Installs what a version needs, in its own folder. */
async function install(dir: string): Promise<void> {
  await run(dir, PREPARE, 'npm', 'ci', '--no-fund', '--no-audit');
  await run(dir, PREPARE, 'node', 'node_modules/electron/install.js');
}

const build = async (dir: string): Promise<void> => {
  await run(dir, PREPARE, 'node', 'scripts/build.mjs');
};

/** Where scripts/startup/system-update.sh says that there are updates of the system. */
const SYSTEM_READY = '/run/retrostation-system';
const SYSTEM_SCRIPT = '/usr/local/lib/retrostation/system-update.sh';

/** Gets ready the updates of the system that need a restart. Whether there are any. */
export async function lookAtSystem(): Promise<boolean> {
  if (!existsSync(SYSTEM_SCRIPT)) return false;
  await run('/', PREPARE, 'systemctl', 'start', 'retrostation-system@look.service');
  return existsSync(SYSTEM_READY);
}

/** Installs the updates of the system, which are used after a restart. */
export async function updateSystem(): Promise<void> {
  await run('/', PREPARE, 'systemctl', 'start', 'retrostation-system@install.service');
}

/**
 * The versions of RetroStation, which come from its repository. A new one is prepared in
 * its own folder. The one before is kept until the new one has opened, and scripts/undo-update.sh
 * brings it back.
 */
export class Updates {
  private readonly root: string;
  private readonly steps: { install: typeof install; build: typeof build };
  /** Where the new version is prepared. */
  private readonly next: string;
  /** What the new version replaced, while it has not opened yet. */
  private readonly previous: string;
  /** The commit that did not open the last time. */
  private readonly refused: string;

  constructor(root: string, steps = { install, build }) {
    this.root = root;
    this.steps = steps;
    this.next = join(root, 'data/update');
    this.previous = join(root, 'data/previous');
    this.refused = join(root, 'data/refused');
  }

  /** The version in use, or null when it can't be updated from here. */
  async version(): Promise<string | null> {
    if (!existsSync(join(this.root, '.git'))) return null;
    return versionIn(await readFile(join(this.root, 'package.json'), 'utf8'));
  }

  /** The commit of a newer version, or null when there is none or it is the one that did not open. */
  async look(): Promise<string | null> {
    const now = await this.version();
    if (!now) return null;
    await git(this.root, 'fetch', '--quiet', 'origin', BRANCH);
    const newest = await git(this.root, 'rev-parse', 'FETCH_HEAD');
    const version = versionIn(await git(this.root, 'show', `${newest}:package.json`));
    const refused = await readFile(this.refused, 'utf8').catch(() => '');
    return isNewer(version, now) && newest !== refused.trim() ? newest : null;
  }

  /** Changes to the version of a commit. The one in use stays the same if anything goes wrong. */
  async change(commit: string): Promise<void> {
    const changed = await this.prepare(commit);
    await rm(this.previous, { recursive: true, force: true });
    await mkdir(this.previous);
    await writeFile(
      join(this.previous, 'commit'),
      `${await git(this.root, 'rev-parse', 'HEAD')}\n`,
    );
    try {
      for (const part of changed) {
        await rename(join(this.root, part), join(this.previous, part));
        await rename(join(this.next, part), join(this.root, part));
      }
      await git(this.root, 'reset', '--quiet', '--hard', commit);
    } catch (error) {
      await run(this.root, ANSWER, 'bash', 'scripts/undo-update.sh');
      throw error;
    } finally {
      await rm(this.next, { recursive: true, force: true });
    }
  }

  /** Keeps the version in use, once it has opened. */
  async accept(): Promise<void> {
    await rm(join(this.previous, 'commit'), { force: true });
  }

  /** Deletes the version before. */
  async clean(): Promise<void> {
    await rm(this.previous, { recursive: true, force: true });
  }

  /** Builds a version in its own folder. Returns the folders to put in place of the ones in use. */
  private async prepare(commit: string): Promise<string[]> {
    await rm(this.next, { recursive: true, force: true });
    await mkdir(this.next, { recursive: true });
    const archive = join(this.next, 'version.tar');
    await git(this.root, 'archive', `--output=${archive}`, commit);
    await run(this.next, ANSWER, 'tar', '-xf', archive);
    const lists = [this.root, this.next].map((dir) => packagesIn(dir));
    const [now, then] = await Promise.all(lists);
    const modules = join(this.next, 'node_modules');
    const same = now === then;
    if (same) await symlink(join(this.root, 'node_modules'), modules);
    else await this.steps.install(this.next);
    await this.steps.build(this.next);
    if (!existsSync(join(this.next, 'dist/main.cjs'))) throw new Error('It could not be built.');
    return same ? ['dist'] : ['dist', 'node_modules'];
  }
}
