import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hasBios, shareBios } from '../src/main/bios.ts';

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
