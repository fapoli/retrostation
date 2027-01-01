import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { forgetMoments, leftAt, putBack, savedAt, takeMoment } from '../src/main/states.ts';

async function setUp(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const folder = join(dir, 'Dolphin Emu');
  await mkdir(folder);
  const states = { dir, core: 'dolphin-emu', name: 'Game' };
  const file = join(folder, 'Game.state');
  const save = async (): Promise<boolean> => (await writeFile(file, 'now'), true);
  return { states, folder, file, save };
}

test('a moment to open at keeps the one of the player', async (t) => {
  const { states, folder, file, save } = await setUp(t);
  await writeFile(file, 'mine');
  await utimes(file, 1000, 1000);
  const moment = await takeMoment(states, save);
  assert.equal(await readFile(moment!, 'utf8'), 'now');
  assert.equal(await readFile(file, 'utf8'), 'mine');
  assert.equal(savedAt(states), 1000_000);
  assert.deepEqual((await readdir(folder)).sort(), ['Game.state', 'Game.state0.entry']);
});

test('without a moment of the player, none is left', async (t) => {
  const { states, folder, save } = await setUp(t);
  await takeMoment(states, save);
  assert.deepEqual(await readdir(folder), ['Game.state0.entry']);
  assert.equal(savedAt(states), null);
});

test('the moment of the player comes back when the other fails or everything stops', async (t) => {
  const { states, folder, file } = await setUp(t);
  await writeFile(file, 'mine');
  const broken = async (): Promise<boolean> => (await writeFile(file, 'half'), false);
  assert.equal(await takeMoment(states, broken), null);
  assert.equal(await readFile(file, 'utf8'), 'mine');
  await writeFile(`${file}.kept`, 'mine');
  await writeFile(file, 'half');
  await putBack(states);
  assert.equal(await readFile(file, 'utf8'), 'mine');
  assert.deepEqual(await readdir(folder), ['Game.state']);
});

test('only the last game opens where it was left', async (t) => {
  const { states, folder, file, save } = await setUp(t);
  const other = { ...states, core: 'SwanStation' };
  await mkdir(join(states.dir, 'SwanStation'));
  await writeFile(join(states.dir, 'SwanStation', 'Game.state0.entry'), 'before');
  await writeFile(file, 'mine');
  assert.equal(leftAt(states), null);
  const moment = await takeMoment(states, save);
  assert.equal(leftAt(states), moment);
  await forgetMoments({ dir: states.dir }, moment);
  assert.equal(leftAt(other), null);
  assert.equal(leftAt(states), moment);
  await forgetMoments({ dir: states.dir, core: 'swanstation' });
  assert.equal(leftAt(states), moment);
  await forgetMoments({ dir: states.dir, core: 'dolphin-emu' });
  assert.equal(leftAt(states), null);
  assert.deepEqual(await readdir(folder), ['Game.state']);
});
