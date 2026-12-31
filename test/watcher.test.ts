import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Watcher } from '../src/main/watcher.ts';

const WAIT = 300;

async function watching(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'retrostation-')));
  await mkdir(join(dir, 'Console'));
  await sleep(200);
  const seen = { changes: 0 };
  const watcher = new Watcher(() => {
    seen.changes++;
    void watcher.follow([dir]);
  }, WAIT);
  t.after(async () => {
    watcher.stop();
    await rm(dir, { recursive: true });
  });
  await watcher.follow([dir]);
  await sleep(WAIT * 2);
  seen.changes = 0;
  return { dir, seen, watcher };
}

test('a file being copied counts once, when it is complete', async (t) => {
  const { dir, seen } = await watching(t);
  const file = join(dir, 'Console', 'Game.chd');
  for (let i = 0; i < 8; i++) {
    await appendFile(file, 'data');
    await sleep(WAIT / 4);
  }
  assert.equal(seen.changes, 0);
  await sleep(WAIT * 2);
  assert.equal(seen.changes, 1);
});

test('new folders, renames and deletions are noticed', async (t) => {
  const { dir, seen } = await watching(t);
  const file = join(dir, 'New', 'Game.zip');
  const steps = [
    () => mkdir(join(dir, 'New')),
    () => writeFile(file, 'data'),
    () => rename(file, join(dir, 'New', 'Other.zip')),
    () => rm(join(dir, 'New'), { recursive: true }),
  ];
  for (const [i, step] of steps.entries()) {
    await step();
    await sleep(WAIT * 3);
    assert.equal(seen.changes, i + 1);
  }
});

test('hidden files do not count', async (t) => {
  const { dir, seen } = await watching(t);
  await writeFile(join(dir, 'Console', '.Game.chd.part'), 'data');
  await sleep(WAIT * 3);
  assert.equal(seen.changes, 0);
});

test('changes during a pause are told afterwards', async (t) => {
  const { dir, seen, watcher } = await watching(t);
  watcher.pause();
  await writeFile(join(dir, 'Console', 'Game.zip'), 'data');
  await sleep(WAIT * 3);
  assert.equal(seen.changes, 0);
  watcher.resume();
  await sleep(WAIT * 2);
  assert.equal(seen.changes, 1);
  watcher.pause();
  watcher.resume();
  await sleep(WAIT * 2);
  assert.equal(seen.changes, 1);
});

test('a folder that cannot be watched counts as changed after a pause', async (t) => {
  const { dir, seen, watcher } = await watching(t);
  await watcher.follow([dir, join(dir, 'missing')]);
  watcher.pause();
  watcher.resume();
  await sleep(WAIT * 2);
  assert.equal(seen.changes, 1);
});
