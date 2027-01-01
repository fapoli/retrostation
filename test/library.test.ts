import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { withBackground } from '../src/main/backgrounds.ts';
import { Catalogue } from '../src/main/catalogue.ts';
import { titleOf } from '../src/main/identify.ts';
import { readDatabase, type Entry } from '../src/main/launchbox.ts';
import { Downloads } from '../src/main/downloads.ts';
import { inkOf, lightenBlackShapes } from '../src/main/logo.ts';
import { resolveCommand } from '../src/main/launch.ts';
import { scan, tellRegions } from '../src/main/scan.ts';
import { Store } from '../src/main/store.ts';
import { letterOf, move, moveInGrid } from '../src/renderer/nav.ts';

test('scans nested folders, skips other files and remembers plays', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  const store = new Store(':memory:');
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true });
  });
  await mkdir(join(dir, 'a/b'), { recursive: true });
  await writeFile(join(dir, 'Zed.sfc'), new Uint8Array(1024));
  await writeFile(join(dir, 'a/b/Alpha.smc'), new Uint8Array(1024));
  await writeFile(join(dir, 'a/notes.txt'), 'x');
  await writeFile(join(dir, 'broken.zip'), 'not a zip');

  const games = await scan([dir, dir], store);
  assert.deepEqual(
    games.map((g) => g.title),
    ['Alpha', 'Zed'],
  );
  store.markPlayed(games[1].path, 123);
  await rm(join(dir, 'a/b/Alpha.smc'));
  const again = await scan([dir, dir], store);
  assert.deepEqual(
    again.map((g) => [g.title, g.lastPlayed]),
    [['Zed', 123]],
  );
});

test('lists the discs of a game only when its emulator can open a list', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  const store = new Store(':memory:');
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true });
  });
  const image = Buffer.alloc(0x9000);
  image.write('CD001  PSP GAME'.padEnd(39), 0x8001, 'latin1');
  await writeFile(join(dir, 'Patapon (USA).iso'), image);
  await writeFile(join(dir, 'Mario (USA).cci'), 'x');
  const disc = Buffer.alloc(0x9000);
  disc.write('\xc2\x33\x9f\x3d', 0x1c, 'latin1');
  const wind = join(dir, 'Wind Waker (USA).iso');
  await writeFile(wind, disc);
  assert.deepEqual(
    (await scan([dir], store)).map((game) => [game.system, game.discs]),
    [
      ['3ds', undefined],
      ['psp', undefined],
      ['gamecube', [wind]],
    ],
  );
});

test('a missing game folder is an empty library', async () => {
  const store = new Store(':memory:');
  assert.deepEqual(await scan(['/nowhere/at/all'], store), []);
  store.close();
});

const XML = `<?xml version="1.0"?><LaunchBox>
<Game><Name>Mega Man 2</Name><DatabaseID>1</DatabaseID><Platform>NES</Platform>
<Overview>Robots &amp; more</Overview><ReleaseDate>1988-12-24T00:00:00-08:00</ReleaseDate>
<Genres>Action; Platform</Genres><CommunityRating>4.5</CommunityRating></Game>
<Game><Name>Mega Man 2</Name><DatabaseID>2</DatabaseID><Platform>Other</Platform></Game>
<GameAlternateName><AlternateName>Rockman 2</AlternateName><DatabaseID>1</DatabaseID></GameAlternateName>
<GameImage><DatabaseID>1</DatabaseID><FileName>shot.png</FileName><Type>Screenshot - Gameplay</Type></GameImage>
<GameImage><DatabaseID>1</DatabaseID><FileName>jp.jpg</FileName><Type>Fanart - Background</Type><Region>Japan</Region></GameImage>
<GameImage><DatabaseID>1</DatabaseID><FileName>us.jpg</FileName><Type>Fanart - Background</Type><Region>North America</Region></GameImage>
</LaunchBox>`;

test('reads the wanted platforms from the zipped database, whatever the chunk size', async () => {
  const zip = zipSync({ 'Mame.xml': strToU8('<x/>'), 'Metadata.xml': strToU8(XML) });
  for (const size of [7, 100000]) {
    const chunks = async function* (): AsyncGenerator<Uint8Array> {
      for (let i = 0; i < zip.length; i += size) yield zip.subarray(i, i + size);
    };
    const [entry, ...others] = await readDatabase(chunks(), ['NES']);
    assert.equal(others.length, 0);
    assert.equal(entry.summary, 'Robots & more');
    assert.equal(entry.year, 1988);
    assert.deepEqual(entry.genres, ['Action', 'Platform']);
    assert.deepEqual(entry.otherNames, ['Rockman 2']);
    assert.equal(entry.art, 'us.jpg');
    assert.equal(entry.logo, null);
  }
});

test('matches titles to entries without mixing up sequels', () => {
  const entry = (title: string, otherNames: string[] = [], votes = 0): Entry =>
    ({ title, otherNames, votes }) as Partial<Entry> as Entry;
  const catalogue = new Catalogue([
    entry('Mega Man 2', ['Rockman 2']),
    entry('Chrono Trigger', [], 900),
    entry('Chrono Trigger+', [], 3),
    entry('Mega Man 4'),
    entry('Iron Tank: The Invasion of Normandy'),
    entry('Final Fantasy II'),
    entry('The Legend of Zelda: A Link to the Past'),
  ]);
  assert.equal(catalogue.find('Rockman 2')?.title, 'Mega Man 2');
  assert.equal(
    catalogue.find('Legend of Zelda - A Link to the Past')?.title,
    'The Legend of Zelda: A Link to the Past',
  );
  assert.equal(catalogue.find('Chrono Trigger')?.title, 'Chrono Trigger');
  assert.equal(catalogue.find('Mega Man IV')?.title, 'Mega Man 4');
  assert.equal(catalogue.find('Iron Tank')?.title, 'Iron Tank: The Invasion of Normandy');
  assert.equal(catalogue.find('Mega Man 3'), null);
  assert.equal(catalogue.find('Final Fantasy III'), null);
});

test('fills in a launch command without splitting the ROM path', () => {
  const command = resolveCommand(
    ['{retroarch}', '{tv}', '-L', '{core:snes9x}', '{rom}'],
    { rom: '/r/A $& B.sfc', pcsx2: '', retroarch: 'emu', settings: '/s.cfg', tv: '' },
    (name) => `/c/${name}`,
  );
  assert.deepEqual(command, ['emu', '-L', '/c/snes9x', '/r/A $& B.sfc']);
});

test('moves between rows, keeping each column and stopping at the edges', () => {
  const lengths = [2, 10];
  let focus = move({ row: 0, columns: [0, 0] }, 'right', lengths);
  focus = move(focus, 'right', lengths);
  assert.deepEqual(focus, { row: 0, columns: [1, 0] });
  focus = move(move(focus, 'down', lengths), 'pageRight', lengths);
  assert.deepEqual(focus, { row: 1, columns: [1, 5] });
  assert.deepEqual(move(focus, 'up', lengths), { row: 0, columns: [1, 5] });
  assert.deepEqual(move({ row: 0, columns: [] }, 'down', []), { row: 0, columns: [] });
});

test('moves over a grid without leaving it, and jumps between letters', () => {
  const titles = ['1942', 'Alpha', 'Asterix', 'Batman', 'Contra', 'Déjà Vu', 'Élan'];
  assert.equal(moveInGrid(0, 'up', titles, 3), 0);
  assert.equal(moveInGrid(1, 'down', titles, 3), 4);
  assert.equal(moveInGrid(5, 'down', titles, 3), 6);
  assert.equal(moveInGrid(6, 'down', titles, 3), 6);
  assert.equal(moveInGrid(6, 'right', titles, 3), 6);
  assert.equal(moveInGrid(1, 'pageRight', titles, 3), 3);
  assert.equal(moveInGrid(3, 'pageLeft', titles, 3), 1);
  assert.equal(moveInGrid(2, 'pageLeft', titles, 3), 1);
  assert.equal(letterOf('Élan'), 'E');
  assert.equal(letterOf('1942'), '#');
});

test('keeps what it knows about the games when the project is moved', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
  t.after(() => rm(dir, { recursive: true }));
  const before = new Store(join(dir, 'x.db'), '/a');
  before.saveRom('/a/roms/x.sfc', 1, 1, { system: 'snes', title: 'X', region: '' });
  before.markPlayed('/a/roms/x.sfc', 5);
  before.close();
  const after = new Store(join(dir, 'x.db'), '/b');
  assert.equal(after.rom('/b/roms/x.sfc', 1, 1)?.lastPlayed, 5);
  after.close();
});

test('turns black letters white, but not the outlines of coloured ones', () => {
  const [clear, black, red] = [
    [0, 0, 0, 0],
    [10, 10, 10, 255],
    [200, 0, 0, 255],
  ];
  const pixels = new Uint8Array([black, clear, black, red, red, black].flat());
  assert.equal(lightenBlackShapes(pixels, 6, 1), true);
  assert.deepEqual([...pixels.slice(0, 4)], [242, 242, 242, 255]);
  assert.deepEqual([...pixels.slice(8)], [black, red, red, black].flat());
  assert.equal(lightenBlackShapes(pixels, 6, 1), false);
});

test('gets what is urgent first, then the rest, and tries failures again', async () => {
  const got: string[] = [];
  let failures = 1;
  const downloads = new Downloads(async (path) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    if (path === 'c' && failures-- > 0) throw new Error('offline');
    got.push(path);
  }, 5);
  downloads.setOthers(['a', 'b', 'c', 'd', 'e', 'f']);
  downloads.setUrgent(['x', 'y']);
  for (let i = 0; i < 200 && got.length < 8; i++) await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([...got].sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'x', 'y']);
  assert.ok(got.indexOf('y') < got.indexOf('d'));
  downloads.setOthers([]);
});

test('a game gets the background that was chosen for it, and the others keep theirs', () => {
  const entry = (title: string): Entry => ({
    ...{ platform: 'Nintendo 64', title, otherNames: [], summary: '', developer: '' },
    ...{ publisher: '', year: null, genres: [], rating: null, votes: 1 },
    ...{ art: 'usual.jpg', logo: null },
  });
  const duke = withBackground(entry('Duke Nukem 64'));
  assert.deepEqual([duke.art, duke.artHeight], ['0fc2eb50-b3bb-448e-a6cc-1b636ffe990b.jpg', 8]);
  const zelda = withBackground(entry("The Legend of Zelda: Majora's Mask"));
  assert.notEqual(zelda.art, 'usual.jpg');
  assert.equal(zelda.usualArt, 'usual.jpg');
  const chrono = { ...entry('Chrono Trigger'), logo: 'usual.png' };
  const own = withBackground({ ...chrono, platform: 'Super Nintendo Entertainment System' });
  assert.notEqual(own.logo, 'usual.png');
  assert.equal(own.usualLogo, 'usual.png');
  const other = entry('Another Game');
  assert.equal(withBackground(other), other);
});

test('finds the part of a logo inside its empty border', () => {
  const pixels = new Uint8Array(5 * 4 * 4);
  assert.equal(inkOf(pixels, 5, 4), null);
  for (const [x, y] of [
    [1, 1],
    [3, 2],
  ])
    pixels[(y * 5 + x) * 4 + 3] = 255;
  assert.deepEqual(inkOf(pixels, 5, 4), { x: 1, y: 1, width: 3, height: 2 });
});

test('a game without a background borrows the one of another console', async () => {
  const game = (id: number, name: string, platform: string): string =>
    `<Game><Name>${name}</Name><DatabaseID>${id}</DatabaseID><Platform>${platform}</Platform></Game>`;
  const image = (id: number, type: string, file: string): string =>
    `<GameImage><DatabaseID>${id}</DatabaseID><FileName>${file}</FileName><Type>${type}</Type></GameImage>`;
  const xml = [
    game(1, 'Aladdin', 'GB') + game(2, 'Aladdin', 'SNES') + game(3, 'Boxxle', 'GB'),
    image(1, 'Screenshot - Gameplay', 'small.png') + image(2, 'Fanart - Background', 'big.jpg'),
    image(3, 'Screenshot - Gameplay', 'boxxle.png'),
  ].join('');
  const zip = zipSync({ 'Metadata.xml': strToU8(xml) });
  const entries = await readDatabase(
    (async function* () {
      yield zip;
    })(),
    ['GB', 'SNES'],
  );
  assert.deepEqual(
    entries.map((entry) => entry.art),
    ['big.jpg', 'big.jpg', 'boxxle.png'],
  );
});

test('the order of the pictures in the database does not matter', async () => {
  const image = (file: string): string =>
    `<GameImage><DatabaseID>1</DatabaseID><FileName>${file}</FileName><Type>Fanart - Background</Type></GameImage>`;
  const artOf = async (files: string[]): Promise<string | null> => {
    const xml = `<Game><Name>Pong</Name><DatabaseID>1</DatabaseID><Platform>GB</Platform></Game>${files.map(image).join('')}`;
    const zip = zipSync({ 'Metadata.xml': strToU8(xml) });
    const chunks = (async function* () {
      yield zip;
    })();
    return (await readDatabase(chunks, ['GB']))[0].art;
  };
  assert.equal(await artOf(['b', 'a', 'c']), 'a');
  assert.equal(await artOf(['c', 'b', 'a']), 'a');
});

test('the region shows only when the same game is there from two of them', () => {
  const game = (title: string, region: string) => ({ system: 'a', title, region });
  const games = [game('Pong', 'USA'), game('Pong', 'Europe'), game('Tetris', 'USA')];
  assert.deepEqual(
    tellRegions(games).map((one) => one.region),
    ['USA', 'Europe', ''],
  );
});

test('nothing is downloaded in the background during a pause', async () => {
  const got: string[] = [];
  const downloads = new Downloads(async (path) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    got.push(path);
  }, 5);
  downloads.setOthers(['a', 'b', 'c', 'd', 'e', 'f']);
  downloads.pause();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual([...got].sort(), ['a', 'b']);
  downloads.resume();
  for (let i = 0; i < 200 && got.length < 6; i++) await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([...got].sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('finds games whose entry has the company in brackets', () => {
  const entry = (title: string, votes: number, otherNames: string[] = []): Entry =>
    ({ title, votes, otherNames }) as Entry;
  const catalogue = new Catalogue([
    entry('Klax (Namco)', 34),
    entry('KLAX (Tengen)', 61),
    entry('Snow Brothers', 122, ['Snow Bros.: Nick & Tom']),
    entry('Transformers: The Game', 90),
    entry('Transformers (Atari)', 40),
    entry('Paperboy / Rampage', 34),
  ]);
  assert.equal(catalogue.find('Klax')?.title, 'KLAX (Tengen)');
  assert.equal(catalogue.find('Klax (Namco)')?.title, 'Klax (Namco)');
  assert.equal(catalogue.find('Snow Bros.')?.title, 'Snow Brothers');
  assert.equal(catalogue.find('Transformers')?.title, 'Transformers (Atari)');
  assert.equal(catalogue.find(titleOf('Paperboy, Rampage (U).zip'))?.title, 'Paperboy / Rampage');
  assert.equal(catalogue.find('Tetris'), null);
});
