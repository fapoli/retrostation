import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { identifyImage } from '../src/main/identify.ts';
import { codeOf, consoleOf } from '../src/main/images.ts';

test('tells the console of a disc image by its contents', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, 'disc.iso');
  const known = async (at: number, bytes: string, start = ''): Promise<string | null> => {
    const file = Buffer.alloc(0x9000);
    file.write(start, 'latin1');
    file.write(bytes, at, 'latin1');
    await writeFile(path, file);
    return consoleOf(path);
  };
  const [gamecube, wii] = ['\xc2\x33\x9f\x3d', '\x5d\x1c\x9e\xa3'];
  assert.equal(await known(0x1c, gamecube), 'gamecube');
  assert.equal(await known(0x18, wii), 'wii');
  assert.equal(await known(0x58 + 0x1c, gamecube, 'RVZ\x01'), 'gamecube');
  assert.equal(await known(0x200 + 0x18, wii, 'WBFS'), 'wii');
  assert.equal(await known(0, 'SEGADISCSYSTEM  '), 'segacd');
  assert.equal(await known(0, 'SEGA SEGASATURN '), 'saturn');
  assert.equal(await known(0, 'SEGA SEGAKATANA '), 'dreamcast');
  assert.equal(await known(0x8001, 'CD001  PSP GAME'.padEnd(39)), 'psp');
  assert.equal(await known(0x8001, 'CD001'), null);
  assert.equal(await consoleOf('/roms/any.cci'), '3ds');
  await writeFile(path, 'short');
  assert.equal(await consoleOf(path), null);
});

/** A PlayStation disc, with only the files that tell which one it is for. */
function playstation(settings: string): Buffer {
  const disc = Buffer.alloc(19 * 2048);
  disc.write('CD001', 16 * 2048 + 1);
  disc.write('PLAYSTATION'.padEnd(32), 16 * 2048 + 8);
  disc.writeUInt32LE(17, 16 * 2048 + 158);
  disc.writeUInt32LE(18, 17 * 2048 + 2);
  disc.write('SYSTEM.CNF;1', 17 * 2048 + 33);
  disc.write(settings, 18 * 2048);
  return disc;
}

test('tells the PlayStation 2 from the first one, also in a CD with a cue sheet', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const iso = join(dir, 'disc.iso');
  const discs = { psx: 'BOOT = cdrom:', ps2: 'BOOT2 = cdrom0:' };
  for (const [id, settings] of Object.entries(discs)) {
    const disc = playstation(settings);
    await writeFile(iso, disc);
    assert.equal(await consoleOf(iso), id);
    const raw = Buffer.alloc(19 * 2352);
    for (let i = 0; i < 19; i++) disc.copy(raw, i * 2352 + 24, i * 2048, (i + 1) * 2048);
    await writeFile(join(dir, 'a disc.bin'), raw);
    await writeFile(join(dir, 'disc.cue'), 'FILE "a disc.bin" BINARY\n  TRACK 01 MODE2/2352\n');
    assert.equal(await consoleOf(join(dir, 'disc.cue')), id);
  }
});

test('reads a compressed PSP disc', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const sectors = Array.from({ length: 17 }, () => Buffer.alloc(2048));
  sectors[16].write('CD001  PSP GAME'.padEnd(39), 1);
  for (const packs of [true, false]) {
    const blocks = sectors.map((sector) => (packs ? deflateRawSync(sector) : sector));
    const head = Buffer.alloc(24 + 18 * 4);
    head.write('CISO');
    head.writeUInt32LE(2048, 16);
    let at = head.length;
    blocks.forEach((block, i) => {
      head.writeUInt32LE((at | (packs ? 0 : 0x80000000)) >>> 0, 24 + i * 4);
      at += block.length;
    });
    head.writeUInt32LE(at, 24 + 17 * 4);
    const path = join(dir, 'game.cso');
    await writeFile(path, Buffer.concat([head, ...blocks]));
    assert.equal(await consoleOf(path), 'psp');
  }
});

test('reads a compressed DVD where some parts are the same as others', async () => {
  const path = join(import.meta.dirname, 'fixtures/repeated.chd');
  assert.equal(await consoleOf(path), 'ps2');
});

test('names a disc image after its file', () => {
  const max = { system: 'ps2', title: 'Max Payne', region: 'USA' };
  assert.deepEqual(identifyImage('/roms/Max Payne (USA).iso', 'ps2'), max);
  assert.equal(identifyImage('/roms/Ubuntu.iso', null), null);
});

test('reads the code of a game, which is in the names of its saves', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, 'disc.iso');
  const codeWith = async (...parts: [number, string][]): Promise<string | null> => {
    const file = Buffer.alloc(0x9000);
    for (const [at, text] of parts) file.write(text, at, 'latin1');
    await writeFile(path, file);
    return codeOf(path);
  };
  assert.equal(await codeWith([0, 'GZLE01'], [0x1c, '\xc2\x33\x9f\x3d']), 'GZLE');
  const packed: [number, string][] = [
    [0, 'RVZ\x01'],
    [0x58, 'GZLE01'],
    [0x58 + 0x1c, '\xc2\x33\x9f\x3d'],
  ];
  assert.equal(await codeWith(...packed), 'GZLE');
  assert.equal(await codeWith([0, 'RSPE01'], [0x18, '\x5d\x1c\x9e\xa3']), '52535045');
  assert.equal(await codeWith([0x8001, 'CD001'], [0x8000 + 883, 'UCUS-98711|6']), 'UCUS98711');
  assert.equal(await codeWith([0x8001, 'CD001']), null);
});
