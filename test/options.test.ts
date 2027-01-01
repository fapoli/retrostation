import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyOptions } from '../src/main/options.ts';

test('puts our core options in place of the ones of the emulators, and keeps the rest', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const [ours, theirs] = [join(dir, 'ours.cfg'), join(dir, 'theirs.cfg')];
  await writeFile(ours, 'a = "1"\nb = "2"\n');
  await applyOptions(ours, theirs);
  assert.equal(await readFile(theirs, 'utf8'), 'a = "1"\nb = "2"\n');
  await writeFile(theirs, 'c = "3"\na = "9"\n');
  await applyOptions(ours, theirs);
  assert.equal(await readFile(theirs, 'utf8'), 'c = "3"\na = "1"\nb = "2"\n');
});
