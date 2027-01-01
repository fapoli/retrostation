import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Cloud, idOf, keyOf } from '../src/main/cloud.ts';
import { Clouds } from '../src/main/clouds.ts';
import { Drive, type Google } from '../src/main/drive.ts';
import { systemsOf } from '../src/main/save-folders.ts';
import type { Sync } from '../src/shared.ts';
import { FakeGoogle } from './fake-google.ts';

const ZELDA = 'Snes9x/Zelda.srm';
const ID = idOf('Snes9x/Zelda');

async function start(t: TestContext) {
  const fake = new FakeGoogle();
  const google = await fake.start();
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(async () => {
    fake.stop();
    await rm(dir, { recursive: true });
  });
  return { fake, google, dir };
}

/** A pretend console with its own folder. */
function consoleIn(dir: string, name: string, google: Google) {
  const place = (path: string): string => join(dir, name, path);
  const cloud = new Cloud(join(dir, name), new Drive(google, 'key'), {}, async () => {});
  return {
    cloud,
    async save(path: string, text: string): Promise<void> {
      await mkdir(dirname(place(path)), { recursive: true });
      await writeFile(place(path), text);
    },
    load: (path: string): Promise<string> => readFile(place(path), 'utf8'),
    has: (path: string): boolean => existsSync(place(path)),
    when: async (path: string): Promise<number> => Math.floor((await stat(place(path))).mtimeMs),
    apart: (): boolean => cloud.games().some((game) => game.apart),
  };
}

async function two(t: TestContext) {
  const { fake, google, dir } = await start(t);
  return { fake, tv: consoleIn(dir, 'tv', google), other: consoleIn(dir, 'other', google) };
}

test('knows which save each file is part of', () => {
  assert.equal(keyOf('Snes9x/Super Mario World (USA).srm'), 'Snes9x/Super Mario World (USA)');
  assert.equal(keyOf('mGBA/Game (V1.2) [!].srm'), 'mGBA/Game (V1.2) [!]');
  assert.equal(keyOf('Flycast/T1234.A1.bin'), keyOf('Flycast/T1234.B2.bin'));
  assert.equal(keyOf('Genesis Plus GX/Sonic CD_128Kbit_cart.brm'), 'Genesis Plus GX/Sonic CD');
  const card = 'dolphin-emu/User/GC/USA/Card A/01-GZLE-gczelda.gci';
  assert.equal(keyOf(card), 'dolphin-emu/User/GC/GZLE');
  assert.equal(
    keyOf('PPSSPP/PSP/SAVEDATA/UCUS98711_DATA01/PARAM.SFO'),
    'PPSSPP/PSP/SAVEDATA/UCUS98711',
  );
  for (const path of [
    'PCSX-ReARMed/Chrono Cross (USA).ldci',
    'Beetle Saturn/Virtua Cop 2 (USA).smpc',
    'dolphin-emu/User/Config/Dolphin.ini',
    'PPSSPP/PSP/NAND/ipl/nandipl_psp2000.ipl',
    '../Snes9x/Zelda.srm',
    'Snes9x/../../Zelda.srm',
    'Snes9x\\..\\..\\Zelda.srm',
  ]) {
    assert.equal(keyOf(path), null, path);
  }
});

test('takes a save from one console to another and back', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.save('Flycast/T1.A1.bin', 'a');
  await tv.save('Flycast/T1.B1.bin', 'b');
  await tv.save('mGBA/Metroid.srm', 'm');
  await tv.cloud.sync();
  assert.equal(fake.saves().length, 3);
  await other.cloud.sync();
  assert.equal(await other.load(ZELDA), 'one');
  assert.equal(await other.load('Flycast/T1.B1.bin'), 'b');
  assert.equal(await other.when(ZELDA), await tv.when(ZELDA));
  await other.save(ZELDA, 'two');
  await other.cloud.sync();
  await other.save(ZELDA, 'three');
  await other.cloud.sync();
  await tv.cloud.sync();
  assert.equal(await tv.load(ZELDA), 'three');
  assert.equal(fake.saves().length, 3);
  assert.equal(tv.apart() || other.apart(), false);
});

test('stops syncing a game that was played on two consoles, and keeps both saves', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  await tv.save(ZELDA, 'tv');
  await other.save(ZELDA, 'other');
  await tv.cloud.sync();
  await other.cloud.sync();
  assert.equal(other.apart(), true);
  assert.equal(tv.apart(), false);
  assert.equal(await other.load(ZELDA), 'other');
  await other.save(ZELDA, 'other again');
  await tv.save(ZELDA, 'tv again');
  await other.cloud.sync();
  await tv.cloud.sync();
  await other.cloud.sync();
  assert.equal(await other.load(ZELDA), 'other again');
  assert.equal(await tv.load(ZELDA), 'tv again');
  await other.cloud.replace(ID);
  assert.equal(await other.load(ZELDA), 'tv again');
  assert.equal(other.apart(), false);
  await other.save(ZELDA, 'after');
  await other.cloud.sync();
  await tv.cloud.sync();
  assert.equal(await tv.load(ZELDA), 'after');
  assert.equal(fake.saves().length, 1);
});

test('does not mix saves that were made before connecting', async (t) => {
  const { tv, other } = await two(t);
  await tv.save(ZELDA, 'tv');
  await other.save(ZELDA, 'other');
  await tv.save('mGBA/Same.srm', 'same');
  await other.save('mGBA/Same.srm', 'same');
  await tv.cloud.sync();
  await other.cloud.sync();
  assert.deepEqual(
    other.cloud
      .games()
      .map(({ title, apart }) => [title, apart])
      .sort(),
    [
      ['Same', false],
      ['Zelda', true],
    ],
  );
  assert.equal(await other.load(ZELDA), 'other');
});

test('notices when two consoles upload the same save at the same time', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  await tv.save(ZELDA, 'tv');
  await other.save(ZELDA, 'other');
  await Promise.all([tv.cloud.sync(), other.cloud.sync()]);
  await Promise.all([tv.cloud.sync(), other.cloud.sync()]);
  assert.equal(Number(tv.apart()) + Number(other.apart()), 1);
  assert.equal(await tv.load(ZELDA), 'tv');
  assert.equal(await other.load(ZELDA), 'other');
  assert.equal(fake.saves().length, 1);
});

test('goes on after a long time without syncing', async (t) => {
  const { tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  for (let i = 0; i < 12; i++) {
    await tv.save(ZELDA, `more ${i}`);
    await tv.cloud.sync();
  }
  await other.cloud.sync();
  assert.equal(await other.load(ZELDA), 'more 11');
});

test('deletes a save from the cloud, and uploads it again when it changes', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  await tv.cloud.delete(ID);
  await tv.cloud.sync();
  await other.cloud.sync();
  assert.equal(fake.saves().length, 0);
  assert.equal(tv.cloud.games().length + other.cloud.games().length, 0);
  assert.equal(await tv.load(ZELDA), 'one');
  assert.equal(await other.load(ZELDA), 'one');
  await tv.save(ZELDA, 'two');
  await tv.cloud.sync();
  assert.equal(fake.saves().length, 1);
  assert.equal(tv.cloud.games().length, 1);
});

test('leaves out the second memory card of the old emulator, here and in the cloud', async (t) => {
  const { tv, other } = await two(t);
  const card = 'PCSX-ReARMed/pcsx-card2.mcd';
  assert.equal(keyOf(card), null);
  await tv.save(card, 'empty');
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  assert.deepEqual([other.has(card), other.has(ZELDA)], [false, true]);
  assert.equal(tv.cloud.games().length, 1);
});

test('changes no save while a game is open', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.cloud.sync();
  await other.cloud.sync();
  await tv.save(ZELDA, 'two');
  await tv.cloud.sync();
  await other.cloud.pause();
  await other.save('mGBA/New.srm', 'half');
  await other.cloud.sync();
  assert.equal(await other.load(ZELDA), 'one');
  assert.equal(fake.saves().length, 1);
  other.cloud.resume();
  await other.cloud.sync();
  assert.equal(await other.load(ZELDA), 'two');
  assert.equal(fake.saves().length, 2);
});

test('names the saves that only have a code after the game that made them', async (t) => {
  const { tv, other } = await two(t);
  await tv.save('Flycast/T1.A1.bin', 'a');
  await tv.cloud.note({ title: 'Crazy Taxi', system: 'dreamcast' }, 0);
  await tv.cloud.sync();
  await other.cloud.sync();
  const { title, console: from } = other.cloud.games()[0];
  assert.deepEqual([title, from], ['Crazy Taxi', 'Sega Dreamcast']);
});

test('corrects the title of a save that went up with only a code', async (t) => {
  const { fake, google, dir } = await start(t);
  const card = 'dolphin-emu/User/GC/USA/Card A/01-GZLE-gczelda.gci';
  const before = consoleIn(dir, 'tv', google);
  await before.save(card, 'wind');
  await before.cloud.sync();
  assert.equal(fake.saves()[0].name, 'GZLE.zip');
  let steps = 0;
  const now = new Cloud(
    ...([join(dir, 'tv'), new Drive(google, 'key'), {}, async () => {}] as const),
    async (key) => (key.endsWith('/GZLE') ? { title: 'The Wind Waker', system: 'gamecube' } : null),
    () => steps++,
  );
  await now.sync();
  assert.equal(fake.saves()[0].name, 'The Wind Waker.zip');
  assert.equal(now.games()[0].title, 'The Wind Waker');
  assert.equal(now.games()[0].console, 'Nintendo GameCube');
  await before.cloud.sync();
  assert.equal(before.cloud.games()[0].console, 'Nintendo GameCube');
  assert.ok(steps >= 3);
});

test('corrects the console of a save, and keeps its title', async (t) => {
  const { google, dir } = await start(t);
  const path = 'PCSX-ReARMed/Metal Gear Solid (USA).srm';
  const place = join(dir, 'tv');
  const syncAs = async (title: string, system: string) => {
    const drive = new Drive(google, 'key');
    const cloud = new Cloud(
      place,
      drive,
      {},
      async () => {},
      async () => ({ title, system }),
    );
    await cloud.sync();
    return cloud.games()[0];
  };
  await consoleIn(dir, 'tv', google).save(path, 'snake');
  assert.equal((await syncAs('Metal Gear Solid', 'gbc')).console, 'Game Boy Color');
  const { title, console: from } = await syncAs('Metal Gear Solid (USA)', 'psx');
  assert.deepEqual([title, from], ['Metal Gear Solid', 'Sony PlayStation']);
});

test('knows the consoles of a save by the folder of its emulator', () => {
  const known = {
    'PCSX-ReARMed': ['psx'],
    'ParaLLEl PS2': ['ps2'],
    'ParaLLEl N64': ['n64'],
    'Beetle Saturn': ['saturn'],
    'Beetle VB': ['virtualboy'],
    Gambatte: ['gb', 'gbc'],
    mGBA: ['gba'],
    Snes9x: ['snes'],
    Nestopia: ['nes'],
    Stella: ['atari2600'],
    PPSSPP: ['psp'],
    Flycast: ['dreamcast'],
    'melonDS DS': ['nds'],
    PicoDrive: ['sega32x'],
    'dolphin-emu': ['gamecube', 'wii'],
    'Genesis Plus GX': ['genesis', 'mastersystem', 'gamegear', 'segacd'],
  };
  for (const [folder, systems] of Object.entries(known)) {
    assert.deepEqual(systemsOf(`${folder}/Game`).sort(), [...systems].sort(), folder);
  }
});

test('does not write a save that is damaged', async (t) => {
  const { fake, tv, other } = await two(t);
  await tv.save(ZELDA, 'one');
  await tv.save('mGBA/Metroid.srm', 'm');
  await tv.cloud.sync();
  fake.saves()[0].data = Buffer.from('nothing');
  await assert.rejects(other.cloud.sync());
  assert.equal([ZELDA, 'mGBA/Metroid.srm'].filter(other.has).length, 1);
});

/** Waits until something is true. */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 300 && !check(); i++) await new Promise((done) => setTimeout(done, 10));
  assert.ok(check());
}

test('connects each player, syncs without internet later, and disconnects', async (t) => {
  const { fake, google, dir } = await start(t);
  const said: Sync[] = [];
  let lost = 0;
  const listener = {
    changed: (sync: Sync) => void said.push(sync),
    lost: () => void lost++,
    gameOf: async () => null,
    brought: async () => {},
  };
  const saves = join(dir, 'saves/Snes9x');
  await mkdir(saves, { recursive: true });
  await writeFile(join(saves, 'Zelda.srm'), 'one');
  const clouds = new Clouds(google, dir, listener);
  clouds.use('');
  assert.deepEqual(clouds.state(), { connected: false, syncing: false });
  fake.phone = 'denied';
  assert.equal(((await clouds.connect()) as { code: string }).code, 'ABCD');
  await until(() => Boolean(said.at(-1)?.problem));
  fake.phone = 'waiting';
  await clouds.connect();
  fake.phone = 'accepted';
  await until(() => clouds.games().length === 1);
  assert.deepEqual(clouds.players(), ['']);
  assert.equal((await stat(join(dir, 'cloud/first.json'))).mode & 0o777, 0o600);
  clouds.use('ana');
  assert.deepEqual([clouds.state().connected, clouds.games()], [false, []]);

  const again = new Clouds(google, dir, listener);
  again.use('');
  assert.equal(again.games()[0].title, 'Zelda');
  await until(() => !again.syncing);
  fake.online = false;
  await again.beforeGame();
  await writeFile(join(saves, 'Zelda.srm'), 'two');
  await again.afterGame({ title: 'Zelda', system: 'snes' }, 0);
  assert.equal(typeof (await again.syncGame(ID)), 'string');
  assert.equal(typeof (await again.connect()), 'string');
  fake.online = true;
  const before = fake.saves()[0].appProperties.version;
  assert.equal(await again.syncGame(ID), null);
  assert.notEqual(fake.saves()[0].appProperties.version, before);

  await again.disconnect();
  assert.deepEqual([again.players(), fake.saves().length], [[], 1]);
  assert.equal(await readFile(join(saves, 'Zelda.srm'), 'utf8'), 'two');
  await until(() => !again.syncing && !clouds.syncing);
  assert.equal(existsSync(join(dir, 'cloud/first.json')), false);

  await again.connect();
  await until(() => again.state().connected && !again.syncing);
  fake.revoked = true;
  const later = new Clouds(google, dir, listener);
  later.use('');
  await until(() => lost === 1);
  assert.equal(later.state().connected, false);
});
