import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { Pcsx2, setUp, settingsOf } from '../src/main/pcsx2.ts';

const SLOT = 'SLUS-20743 (0A1B2C3D).01.p2s';
const whole = (text: string): Buffer =>
  Buffer.concat([Buffer.from(text), Buffer.from('PK\x05\x06', 'latin1'), Buffer.alloc(18)]);

function reply(good: boolean, body = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(5);
  head.writeUInt32LE(5 + body.length);
  head[4] = good ? 0 : 0xff;
  return Buffer.concat([head, body]);
}

const text = (value: string): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(value.length + 1);
  return reply(true, Buffer.concat([length, Buffer.from(`${value}\0`)]));
};

/** Something that answers like PCSX2, only the first of what arrives together. */
async function emulator(t: TestContext, onSave: (slot: string) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'rs-'));
  await mkdir(join(dir, 'sstates'));
  const asked: number[] = [];
  let connected = 0;
  const server = createServer((socket) => {
    connected++;
    socket.on('close', () => connected--);
    socket.on('error', () => {});
    socket.on('data', (data) => {
      const what = data[4];
      asked.push(what);
      if (what === 9) onSave(join(dir, 'sstates', SLOT));
      if (what === 12) socket.write(text('SLUS-20743'));
      else if (what === 13) socket.write(text('0a1b2c3d'));
      else if (what === 15) socket.write(reply(true, Buffer.from([1, 0, 0, 0])));
      else socket.write(reply(true));
    });
  });
  await new Promise<void>((resolve) => server.listen(join(dir, 'pcsx2.sock'), resolve));
  const pcsx2 = new Pcsx2(dir, dir);
  t.after(async () => {
    pcsx2.close();
    server.close();
    await rm(dir, { recursive: true });
  });
  return {
    dir,
    pcsx2,
    asked,
    connected: () => connected,
    states: { dir: join(dir, 'states'), core: 'PCSX2', name: 'Game' },
  };
}

test('a moment counts as saved only once it is whole', async (t) => {
  const { pcsx2, states } = await emulator(t, (slot) => {
    void writeFile(slot, 'half').then(() =>
      setTimeout(() => void writeFile(slot, whole('now')), 400),
    );
  });
  pcsx2.open(() => {});
  assert.equal(await pcsx2.save(states), true);
  assert.deepEqual(await readFile(join(states.dir, 'PCSX2/Game.state')), whole('now'));
});

test('a game that refuses to save keeps the moment of before', async (t) => {
  const { pcsx2, states } = await emulator(t, () => {});
  const file = join(states.dir, 'PCSX2/Game.state');
  await mkdir(join(states.dir, 'PCSX2'), { recursive: true });
  await writeFile(file, 'mine');
  pcsx2.open(() => {});
  assert.equal(await pcsx2.save(states), false);
  assert.equal(await readFile(file, 'utf8'), 'mine');
});

test('loading gives the emulator the moment of the player', async (t) => {
  const { dir, pcsx2, asked, states } = await emulator(t, () => {});
  await mkdir(join(states.dir, 'PCSX2'), { recursive: true });
  await writeFile(join(states.dir, 'PCSX2/Game.state'), 'mine');
  const heard: string[] = [];
  pcsx2.open((status) => heard.push(status));
  pcsx2.ask();
  await pcsx2.load(states);
  pcsx2.ask();
  await wait(100);
  assert.equal(heard.length, 2);
  assert.equal(await readFile(join(dir, 'sstates', SLOT), 'utf8'), 'mine');
  assert.deepEqual(asked, [15, 12, 13, 10, 15]);
});

test('it says how the game is, and nothing when there is nobody to ask', async (t) => {
  const { dir, pcsx2 } = await emulator(t, () => {});
  const heard: string[] = [];
  pcsx2.open((status) => heard.push(status));
  pcsx2.ask();
  await wait(200);
  assert.deepEqual(heard, ['GET_STATUS PAUSED']);
  const alone = new Pcsx2(dir, join(dir, 'nowhere'));
  alone.open((status) => heard.push(status));
  alone.ask();
  await wait(200);
  alone.close();
  assert.equal(heard.length, 1);
});

test('it hangs up before asking the emulator to close, which waits for that', async (t) => {
  const { pcsx2, connected } = await emulator(t, () => {});
  pcsx2.open(() => {});
  pcsx2.ask();
  await wait(100);
  assert.equal(connected(), 1);
  pcsx2.quit();
  await wait(100);
  assert.equal(connected(), 0);
});

test('the settings have the card of the game and the picture that was chosen', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rs-'));
  t.after(() => rm(dir, { recursive: true }));
  const card = { dir: join(dir, 'cards'), name: 'Game.ps2' };
  const setup = { bios: join(dir, 'bios'), card, lines: true, high: true };
  await setUp(dir, setup);
  const settings = await readFile(join(dir, 'inis/PCSX2.ini'), 'utf8');
  for (const line of ['Slot1_Filename = Game.ps2', 'upscale_multiplier = 4', 'TVShader = 5']) {
    assert.ok(settings.split('\n').includes(line), line);
  }
  assert.match(
    settingsOf({ ...setup, lines: false, high: false }, ''),
    /multiplier = 1\nTVShader = 0/,
  );
  assert.ok((await readdir(dir)).includes('cards'));
});
