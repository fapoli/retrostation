import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Updates } from '../src/main/updates.ts';
import { changesOf, isNewer, missingFor } from '../src/main/versions.ts';

const temporary = mkdtempSync(join(tmpdir(), 'retrostation-'));
after(() => rmSync(temporary, { recursive: true }));

const run = (dir: string, program: string, ...args: string[]): string =>
  execFileSync(program, args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
const put = (dir: string, files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
};
const read = (dir: string, name: string): string => readFileSync(join(dir, name), 'utf8');

const steps = {
  install: async (dir: string) => {
    mkdirSync(join(dir, 'node_modules'));
    put(dir, {
      'node_modules/list': JSON.parse(read(dir, 'package-lock.json')).packages.lib.version,
    });
  },
  build: async (dir: string) => {
    if (read(dir, 'code') === 'broken') throw new Error('broken');
    mkdirSync(join(dir, 'dist'));
    put(dir, { 'dist/main.cjs': read(dir, 'code') });
  },
};

/** A repository with a version, and a computer that has it installed. */
function computer(name: string) {
  const origin = join(temporary, name);
  const root = `${origin}-installed`;
  mkdirSync(join(origin, 'scripts'), { recursive: true });
  run(origin, 'git', 'init', '--quiet', '--initial-branch=main');
  const undo = readFileSync(join(import.meta.dirname, '../scripts/undo-update.sh'), 'utf8');
  put(origin, { 'scripts/undo-update.sh': undo, '.gitignore': 'dist\nnode_modules\n/data\n' });
  const listOf = (list: string, version: string): string =>
    JSON.stringify({ version, packages: { '': { version }, lib: { version: list } } });
  const publish = (code: string, list: string, version: string): string => {
    const about = JSON.stringify({ version });
    put(origin, { code, 'package-lock.json': listOf(list, version), 'package.json': about });
    run(origin, 'git', 'add', '.');
    const who = ['-c', 'user.name=a', '-c', 'user.email=a@b.c', '-c', 'commit.gpgsign=false'];
    run(origin, 'git', ...who, 'commit', '--quiet', '--message=x');
    return run(origin, 'git', 'rev-parse', 'HEAD');
  };
  const first = publish('one', 'a', '1.0.0');
  run(temporary, 'git', 'clone', '--quiet', origin, root);
  for (const part of ['data', 'dist', 'node_modules']) mkdirSync(join(root, part));
  put(root, { 'data/save': 'mine', 'dist/main.cjs': 'one', 'node_modules/list': 'a' });
  return { root, publish, first, updates: new Updates(root, steps) };
}

test('finds a new version and changes to it, without touching the saved games', async () => {
  const { root, publish, first, updates } = computer('change');
  assert.equal(await updates.look(), null);
  publish('not a new version', 'a', '1.0.0');
  assert.equal(await updates.look(), null);
  const second = publish('two', 'a', '1.0.1');
  assert.equal(await updates.look(), second);
  await updates.change(second);
  assert.deepEqual(
    ['code', 'dist/main.cjs', 'node_modules/list', 'data/save'].map((file) => read(root, file)),
    ['two', 'two', 'a', 'mine'],
  );
  assert.equal(read(root, 'data/previous/commit').trim(), first);
  assert.equal(await updates.look(), null);
  await updates.accept();
  assert.equal(existsSync(join(root, 'data/previous/commit')), false);
  await updates.clean();
  assert.equal(existsSync(join(root, 'data/previous')), false);
  assert.equal(existsSync(join(root, 'data/update')), false);
});

test('a version that needs other packages brings them, and goes back with them', async () => {
  const { root, publish, first, updates } = computer('packages');
  const second = publish('two', 'b', '1.1.0');
  await updates.look();
  await updates.change(second);
  assert.equal(read(root, 'node_modules/list'), 'b');
  run(root, 'bash', 'scripts/undo-update.sh', '--refuse');
  assert.deepEqual(
    ['code', 'dist/main.cjs', 'node_modules/list', 'data/save'].map((file) => read(root, file)),
    ['one', 'one', 'a', 'mine'],
  );
  assert.equal(await updates.version(), '1.0.0');
  assert.equal(run(root, 'git', 'rev-parse', 'HEAD'), first);
  assert.equal(await updates.look(), null);
  const third = publish('three', 'b', '1.1.1');
  assert.equal(await updates.look(), third);
});

test('a version that can not be built changes nothing', async () => {
  const { root, publish, first, updates } = computer('broken');
  const second = publish('broken', 'a', '2.0.0');
  await updates.look();
  await assert.rejects(updates.change(second));
  assert.deepEqual([read(root, 'code'), read(root, 'dist/main.cjs')], ['one', 'one']);
  assert.equal(run(root, 'git', 'rev-parse', 'HEAD'), first);
});

test('a folder that does not come from the repository has no updates', async () => {
  const updates = new Updates(mkdtempSync(join(temporary, 'copy-')), steps);
  assert.equal(await updates.version(), null);
  assert.equal(await updates.look(), null);
});

test('knows which version comes after another', () => {
  assert.equal(isNewer('1.10.0', '1.9.5'), true);
  assert.equal(isNewer('2.0.0', '1.9.9'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('1.0.9', '1.1.0'), false);
  assert.throws(() => isNewer('1.0', '1.0.0'));
});

test('a version is only published when it is new and its changes are written down', () => {
  const log = '# Changelog\n\n## 1.1.0\n\n- More games.\n\n## 1.0.1\n\n## 1.0.0\n\n- The first.\n';
  assert.equal(changesOf(log, '1.1.0'), '- More games.');
  assert.equal(missingFor('1.1.0', '1.0.0', log), null);
  assert.equal(missingFor('1.0.0', null, log), null);
  assert.match(missingFor('1.0.0', '1.0.0', log)!, /already published/);
  assert.match(missingFor('1.0.1', '1.0.0', log)!, /says nothing/);
  assert.match(missingFor('1.2.0', '1.1.0', log)!, /says nothing/);
});
