import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { addOptions } from '../src/main/options.ts';

test('adds the new core options and keeps the ones of the user', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const [ours, theirs] = [join(dir, 'ours.cfg'), join(dir, 'theirs.cfg')];
  await writeFile(ours, 'a = "1"\nb = "2"\n');
  await addOptions(ours, theirs);
  assert.equal(await readFile(theirs, 'utf8'), 'a = "1"\nb = "2"\n');
  await writeFile(theirs, 'a = "9"\n');
  await addOptions(ours, theirs);
  assert.equal(await readFile(theirs, 'utf8'), 'a = "9"\nb = "2"\n');
});
