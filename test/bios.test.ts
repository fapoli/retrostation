import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hasBios, missingBios, shareBios } from '../src/main/bios.ts';

test('copies each BIOS to its emulator, and takes it back when it is deleted', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const [from, to] = [join(dir, 'bios'), join(dir, 'system')];
  await shareBios(from, to);
  assert.equal(await hasBios('ps2', to), false);
  assert.equal(await hasBios('psx', to), true);
  const bios = Buffer.alloc(4 * 1024 * 1024);
  bios.write('ROMDIR', 0x2740);
  await mkdir(join(from, 'any'));
  await writeFile(join(from, 'any', 'Mine.BIN'), bios);
  await writeFile(join(from, 'notes.txt'), 'hello');
  await shareBios(from, to);
  assert.equal(await hasBios('ps2', to), true);
  assert.ok(existsSync(join(from, 'any', 'Mine.BIN')));
  await writeFile(join(to, 'pcsx2/bios/by-hand.bin'), 'x');
  await rm(join(from, 'any'), { recursive: true });
  await shareBios(from, to);
  assert.equal(await hasBios('ps2', to), false);
  assert.ok(existsSync(join(to, 'pcsx2/bios/by-hand.bin')));
});

test('gives a BIOS the name that its emulator expects', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const [from, to] = [join(dir, 'bios'), join(dir, 'system')];
  await mkdir(from);
  assert.equal(await hasBios('segacd', to), false);
  assert.equal(await hasBios('dreamcast', to), true);
  await writeFile(join(from, 'BIOS_cd_u.BIN'), 'a revision of the BIOS');
  await writeFile(join(from, 'DC_BOOT.bin'), 'another');
  await shareBios(from, to);
  assert.equal(await hasBios('segacd', to), true);
  assert.equal(await hasBios('saturn', to), false);
  assert.ok((await readdir(to)).includes('bios_CD_U.bin'));
  assert.ok(existsSync(join(to, 'dc/dc_boot.bin')));
});

test('tells the BIOS of each PlayStation by its region', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const [from, to] = [join(dir, 'bios'), join(dir, 'system')];
  await mkdir(from);
  const bios = (version: string): Buffer => {
    const file = Buffer.alloc(512 * 1024);
    file.write(`Sony Computer Entertainment Inc.\0${version}`, 0x100);
    return file;
  };
  await writeFile(join(from, 'one.bin'), bios('System ROM Version 2.2 12/04/95 A'));
  await writeFile(join(from, 'two.bin'), bios('System ROM Version 4.1 12/16/97 E'));
  await writeFile(join(from, 'three.bin'), bios(''));
  await shareBios(from, to);
  const names = (await readdir(to)).filter((name) => name.endsWith('.bin')).sort();
  assert.deepEqual(names, ['scph5500.bin', 'scph5501.bin', 'scph5502.bin']);
});

test('knows which BIOS a disc needs by its region', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const disc = async (mark: string, at: number, region: string | number): Promise<string> => {
    const sector = Buffer.alloc(2048 * 20);
    sector.write(mark);
    if (typeof region === 'string') sector.write(region, at);
    else sector[at] = region;
    const path = join(dir, `${mark}-${region}.iso`);
    await writeFile(path, sector);
    return path;
  };
  const saturn = (region: string) => disc('SEGA SEGASATURN ', 0x40, region.padEnd(16));
  const segaCd = (region: number) => disc('SEGADISCSYSTEM  ', 0x20b, region);
  assert.equal(await missingBios('saturn', dir, await saturn('U')), 'American BIOS');
  await writeFile(join(dir, 'mpr-17933.bin'), 'x');
  await writeFile(join(dir, 'bios_CD_U.bin'), 'x');
  assert.equal(await missingBios('saturn', dir, await saturn('U')), null);
  assert.equal(await missingBios('saturn', dir, await saturn('E')), null);
  assert.equal(await missingBios('saturn', dir, await saturn('JTUBKAEL')), null);
  assert.equal(await missingBios('saturn', dir, await saturn('J')), 'Japanese BIOS');
  assert.equal(await missingBios('segacd', dir, await segaCd(0x7a)), null);
  assert.equal(await missingBios('segacd', dir, await segaCd(0xa1)), 'Japanese BIOS');
  assert.equal(await missingBios('segacd', dir, await segaCd(0x64)), 'European BIOS');
  assert.equal(await missingBios('segacd', dir, join(dir, 'gone.iso')), null);
  assert.equal(await missingBios('ps2', dir, join(dir, 'gone.iso')), 'BIOS');
});
