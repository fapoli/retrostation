import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { zipSync } from 'fflate';
import { identify, parseName } from '../src/main/identify.ts';
import { SYSTEMS } from '../src/main/systems.ts';

const rom = new Uint8Array(1024).fill(7);
SYSTEMS.find((s) => s.id === 'snes')!.names[crc32(rom).toString(16).padStart(8, '0')] =
  'Known Game, The - Part 2 (USA)';
const known = { system: 'snes', title: 'The Known Game: Part 2', region: 'USA' };

test('recognizes a ROM by its contents, whatever the file is called', () => {
  assert.deepEqual(identify('/roms/x1.sfc', rom), known);
});

test('ignores the 512-byte header of some .smc dumps', () => {
  const headered = new Uint8Array(1536);
  headered.set(rom, 512);
  assert.deepEqual(identify('/roms/x1.smc', headered), known);
});

test('looks inside zip files', () => {
  const zip = zipSync({ 'readme.txt': new Uint8Array(3), 'x1.sfc': rom });
  assert.deepEqual(identify('/roms/x1.zip', zip), known);
  assert.equal(identify('/roms/y.zip', zipSync({ 'a.txt': new Uint8Array(3) })), null);
});

test('falls back to the file name for an unknown dump', () => {
  assert.deepEqual(identify('/roms/My_Homebrew (World) [!].sfc', new Uint8Array(1024)), {
    system: 'snes',
    title: 'My Homebrew',
    region: 'World',
  });
});

test('cleans up catalogue names', () => {
  assert.deepEqual(parseName('Legend of Zelda, The - A Link to the Past (USA)'), {
    title: 'The Legend of Zelda: A Link to the Past',
    region: 'USA',
  });
  assert.equal(parseName('Breakout ~ Breakaway IV (USA)').title, 'Breakout');
});

test('lists the consoles by release date', () => {
  const ids = SYSTEMS.map((s) => s.id);
  assert.deepEqual(ids, [
    'atari2600',
    'nes',
    'mastersystem',
    'gb',
    'genesis',
    'gamegear',
    'snes',
    'segacd',
    'sega32x',
    'saturn',
    'virtualboy',
    'psx',
    'n64',
    'gbc',
    'dreamcast',
    'ps2',
    'gba',
    'gamecube',
    'nds',
    'psp',
    'wii',
    '3ds',
  ]);
});

test('recognizes Nintendo 64 dumps in any byte order', () => {
  const native = Buffer.from([0x80, 0x37, 0x12, 0x40, 1, 2, 3, 4]);
  const names = SYSTEMS.find((s) => s.id === 'n64')!.names;
  names[crc32(native).toString(16).padStart(8, '0')] = 'Sixty Four (USA)';
  const swapped = [native, Buffer.from(native).swap16(), Buffer.from(native).swap32()];
  for (const dump of swapped) assert.equal(identify('/r/a.n64', dump)?.title, 'Sixty Four');
});

test('leaves out the number that some collections put first', () => {
  const titleOf = (name: string): string | undefined =>
    identify(`/r/${name}.gba`, new Uint8Array(1024))?.title;
  assert.equal(titleOf('0399 - Wolfenstein 3D (U)'), 'Wolfenstein 3D');
  assert.equal(titleOf('2006 FIFA World Cup (U)'), '2006 FIFA World Cup');
  assert.equal(titleOf('1080 Snowboarding (U)'), '1080 Snowboarding');
});
