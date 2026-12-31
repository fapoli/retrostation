import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { joinDiscs, writePlaylist } from '../src/main/discs.ts';
import { identifyZip } from '../src/main/identify.ts';
import { zipNames } from '../src/main/zip.ts';

const disc = (path: string, lastPlayed: number | null = null) => ({
  ...{ path, size: 1, mtime: 1, lastPlayed },
  ...{ system: 'psx', title: 'Metal Gear Solid', region: 'USA' },
});

test('joins the discs of a game in order, and keeps other versions apart', () => {
  const [one, two] = [1, 2].map((n) => `/roms/Metal Gear Solid (USA) (Disc ${n}).zip`);
  const other = '/roms/Metal Gear Solid (Europe) (Disc 1).zip';
  const games = joinDiscs([disc(two, 5), disc(other), disc(one)]);
  assert.deepEqual(
    games.map((game) => [game.path, game.discs, game.lastPlayed]),
    [
      [one, [one, two], 5],
      [other, [other], null],
    ],
  );
});

test('knows a zipped disc by the name of its file', () => {
  const mgs = { system: 'psx', title: 'Metal Gear Solid', region: 'USA' };
  assert.deepEqual(
    identifyZip('/roms/Metal Gear Solid (USA) (Disc 1).zip', ['a.bin', 'a.cue']),
    mgs,
  );
  assert.equal(identifyZip('/roms/Max Payne (USA).zip', ['x.iso']), null);
  assert.equal(identifyZip('/roms/Zelda (USA).zip', ['Zelda.sfc']), null);
});

test('reads the names in a zip and writes the playlist of a game', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const zip = join(dir, 'a.zip');
  await writeFile(zip, zipSync({ 'a.bin': new Uint8Array(9), 'a.cue': new Uint8Array(3) }));
  assert.deepEqual(await zipNames(zip), ['a.bin', 'a.cue']);
  await writeFile(zip, 'not a zip');
  await assert.rejects(zipNames(zip));

  const discs = ['/roms/Game (USA) (Disc 1).chd', '/roms/Game (USA) (Disc 2).chd'];
  const playlist = await writePlaylist(discs, dir);
  assert.equal(playlist, join(dir, 'Game (USA).m3u'));
  assert.equal(await readFile(playlist, 'utf8'), `${discs.join('\n')}\n`);
});
