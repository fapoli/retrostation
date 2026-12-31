import assert from 'node:assert/strict';
import { advance, aim, still } from '../src/renderer/glide.ts';
import { test } from 'node:test';
import type { Game, Library } from '../src/shared.ts';
import { ago } from '../src/renderer/ago.ts';
import { buildRows, describe, keepFocus } from '../src/renderer/model.ts';
import { buildIndex, find, moveInSearch, openSearch, press } from '../src/renderer/search.ts';
import { rowTarget, scrollTarget } from '../src/renderer/nav.ts';
import { Repeater } from '../src/renderer/repeater.ts';

test('holding a direction waits, then steps at a steady pace that grows a little', () => {
  const repeater = new Repeater();
  assert.equal(repeater.press('right', 0), 'new');
  assert.equal(repeater.press('right', 5), null);
  const steps: number[] = [];
  for (let now = 0; now <= 5000; now += 10) if (repeater.tick(now)) steps.push(now);
  assert.equal(steps[0], 330);
  const within = (from: number, to: number): number =>
    steps.filter((s) => s >= from && s < to).length;
  assert.equal(within(500, 1500), 7);
  assert.ok(within(4000, 5000) <= 13);
  repeater.release('right', 0);
  assert.equal(repeater.tick(9000), null);
});

test('opening and going back never repeat', () => {
  const repeater = new Repeater();
  repeater.press('open', 0);
  assert.equal(repeater.tick(5000), null);
});

test('scrolling stops when the end reaches the edge of the view', () => {
  assert.equal(scrollTarget(300, 1000, 400), 300);
  assert.equal(scrollTarget(900, 1000, 400), 600);
  assert.equal(scrollTarget(100, 300, 400), 0);
});

test('the focus follows a game when a new row appears above it', () => {
  const game = (path: string, lastPlayed: number | null): Game => ({
    ...{ path, system: 'a', title: path, otherNames: [], region: '', lastPlayed, details: null },
  });
  const library = (played: number | null): Library => ({
    romsDir: '',
    canTurnOff: false,
    systems: [{ id: 'a', name: 'A', logo: '' }],
    games: [game('x', null), game('y', played)],
  });
  const [before, after] = [buildRows(library(null)), buildRows(library(5))];
  assert.deepEqual(
    after.map((row) => row.name),
    ['Recently played', 'Consoles', 'A'],
  );
  assert.deepEqual(keepFocus(before, { row: 1, columns: [0, 1] }, after), {
    row: 2,
    columns: [0, 0, 1],
  });
});

const named = (title: string, otherNames: string[] = []): Game => ({
  ...{ path: title, system: 'a', title, otherNames, region: '', lastPlayed: null, details: null },
});
const shelf: Library = {
  ...{ romsDir: '', canTurnOff: false, systems: [] },
  games: [
    named('Super Mega Man'),
    named('Mega Man IV'),
    named('The Mega Team'),
    named('Pokémon Red'),
    named('Final Fantasy III', ['Final Fantasy VI']),
    named('Virtua Racing'),
  ],
};

test('search finds the start of a title first, then its words, ignoring accents and spaces', () => {
  const titles = (text: string): string[] =>
    find(buildIndex(shelf), text).map((game) => game.title);
  assert.deepEqual(titles('mega'), ['Mega Man IV', 'The Mega Team', 'Super Mega Man']);
  assert.deepEqual(titles('MEGA MAN 4'), ['Mega Man IV']);
  assert.deepEqual(titles('megaman'), ['Super Mega Man', 'Mega Man IV']);
  assert.deepEqual(titles('pokemon'), ['Pokémon Red']);
  assert.deepEqual(titles('final fantasy 6'), ['Final Fantasy III']);
  assert.deepEqual(titles('vi'), ['Virtua Racing']);
  assert.deepEqual(titles('zzz'), []);
  assert.equal(titles('').length, 6);
});

test('the focus goes from the on-screen keyboard to the results and back', () => {
  const start = openSearch(shelf);
  let search = { ...start, key: 5 };
  search = moveInSearch(search, 'right');
  assert.equal(search.onResults, true);
  search = moveInSearch(search, 'down');
  assert.equal(search.index, 4);
  search = moveInSearch(search, 'left');
  assert.deepEqual([search.onResults, search.key], [false, 5]);
  assert.equal(moveInSearch({ ...start, key: 33 }, 'down').key, 37);
  assert.equal(moveInSearch({ ...start, key: 38 }, 'up').key, 34);
  assert.equal(moveInSearch({ ...start, results: [], key: 5 }, 'right').onResults, false);
});

test('the wide keys add one space at a time, delete and clear', () => {
  assert.equal(press('ab', 'space'), 'ab ');
  assert.equal(press('ab ', 'space'), 'ab ');
  assert.equal(press('', 'space'), '');
  assert.equal(press('ab', 'delete'), 'a');
  assert.equal(press('ab', 'clear'), '');
});

test('a glide gets there quickly and never goes too far', () => {
  let glide = aim(still(0), 100, Infinity);
  const positions: number[] = [];
  for (let i = 0; i < 40; i++) {
    glide = advance(glide, 1 / 60);
    positions.push(glide.position);
  }
  assert.ok(positions[8] > 85);
  assert.ok(Math.max(...positions) <= 100);
  assert.ok(Math.abs(positions[39] - 100) < 0.1);
});

test('a glide keeps a steady speed while targets keep coming', () => {
  let glide = still(0);
  const speeds: number[] = [];
  for (let i = 0; i < 100; i++) {
    if (i % 10 === 0) glide = aim(glide, glide.target + 100, i === 0 ? Infinity : 1 / 6);
    glide = advance(glide, 1 / 60);
    if (i >= 50) speeds.push(glide.speed);
  }
  assert.ok(Math.max(...speeds) - Math.min(...speeds) < 30);
});

test('never leaves the end of a row at the top', () => {
  const bottoms = [100, 200, 300, 400, 500];
  assert.equal(rowTarget(bottoms, 0, 230), 0);
  assert.equal(rowTarget(bottoms, 2, 230), 200);
  assert.equal(rowTarget(bottoms, 4, 230), 300);
  assert.equal(rowTarget(bottoms, 1, 50), 100);
  assert.equal(rowTarget(bottoms, 3, 900), 0);
  assert.equal(rowTarget([], 0, 900), 0);
});

test('the age of a saved moment is told in the largest whole unit', () => {
  const now = Date.UTC(2026, 11, 28, 12);
  const minute = 60_000;
  assert.equal(ago(now - 20_000, now), 'just now');
  assert.equal(ago(now - 2.5 * minute, now), '2 minutes ago');
  assert.equal(ago(now - 90 * minute, now), '1 hour ago');
  assert.equal(ago(now - 26 * 60 * minute, now), 'yesterday');
});

test('a double press counts once, and moving can be quick', () => {
  const repeater = new Repeater();
  assert.equal(repeater.press('open', 1000), 'new');
  repeater.release('open', 1050);
  assert.equal(repeater.press('open', 1200), 'double');
  assert.equal(repeater.press('open', 1400), null);
  repeater.release('open', 1450);
  assert.equal(repeater.press('open', 1700), 'new');
  assert.equal(repeater.press('right', 2000), 'new');
  repeater.release('right', 2040);
  assert.equal(repeater.press('right', 2110), 'new');
  repeater.release('right', 2150);
  assert.equal(repeater.press('right', 2170), 'double');
});

test('the facts about a game are its year, publisher, genres and rating', () => {
  const details = {
    summary: '',
    publisher: 'Konami',
    year: 1998,
    genres: ['Shooter', 'Stealth', 'Action'],
    rating: 4.71,
  };
  const game = named('Metal Gear Solid');
  const all = { ...details, votes: 1, art: null, logo: null };
  assert.equal(describe(game, all), '1998  ·  Konami  ·  Shooter, Stealth  ·  4.7/5');
});
