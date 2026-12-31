import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Player } from '../src/shared.ts';
import { Players, savesOf } from '../src/main/players.ts';
import { Store } from '../src/main/store.ts';
import type { Action } from '../src/renderer/repeater.ts';
import {
  actOnWho,
  editView,
  type Outcome,
  firstView,
  MAX_PLAYERS,
  NAME_KEYS,
  withName,
  type Who,
} from '../src/renderer/who.ts';

const person = (id: string) => ({ id, name: id, avatar: 'mario' });
const FACES = Array.from({ length: 28 }, (_, i) => `face${i}`);
const done = NAME_KEYS.indexOf('done');

test('the first player keeps the plays from before, and the others have their own', () => {
  const store = new Store(':memory:', '/a');
  const players = new Players(store);
  store.saveRom('/a/x.sfc', 1, 1, { system: 'snes', title: 'X', region: '' });
  store.markPlayed('/a/x.sfc', 5);
  const [first, second] = [players.add('Ann', 'mario'), players.add('Bob', 'link')];
  const played = () => store.rom('/a/x.sfc', 1, 1)?.lastPlayed;
  store.player = first.id;
  assert.equal(played(), 5);
  store.player = second.id;
  assert.equal(played(), null);
  store.markPlayed('/a/x.sfc', 9);
  assert.equal(played(), 9);
  const games = [{ path: '/a/x.sfc' }, { path: '/a/y.chd', discs: ['/a/y.chd', '/a/x.sfc'] }];
  assert.deepEqual(store.plays(games), { '/a/x.sfc': 9, '/a/y.chd': 9 });
  store.player = 'new';
  assert.deepEqual(store.plays(games), {});
  store.player = first.id;
  assert.deepEqual(store.plays(games.slice(0, 1)), { '/a/x.sfc': 5 });
  assert.equal(played(), 5);
  assert.deepEqual(players.list(), [first, second]);
  store.close();
});

test('the first start asks for a name and an avatar', () => {
  let who = firstView([]);
  assert.equal(who.view, 'name');
  assert.equal(actOnWho(who, 'back', [], FACES), who);
  who = { view: 'name', name: '', key: done };
  assert.equal(actOnWho(who, 'open', [], FACES), who);
  who = withName({ view: 'name', name: '', key: done }, 'ana maría');
  assert.equal(who.view === 'name' && who.name, 'Ana María');
  const avatar = actOnWho(who, 'open', [], FACES) as Who;
  assert.deepEqual(avatar, { view: 'avatar', name: 'Ana María', index: 0 });
  const down = actOnWho(avatar, 'down', [], FACES) as Who;
  assert.deepEqual(actOnWho(down, 'open', [], FACES), {
    create: { name: 'Ana María', avatar: 'face7' },
  });
});

test('chooses a player or a new one, and goes back to the games', () => {
  const players = [person('a'), person('b')];
  assert.deepEqual(actOnWho(firstView(players, 1), 'open', players, FACES), { choose: players[1] });
  assert.deepEqual(actOnWho(firstView(players), 'home', players, FACES), { leave: true });
  const fresh = actOnWho({ view: 'people', index: 2 }, 'open', players, FACES) as Who;
  assert.equal(fresh.view, 'name');
  assert.deepEqual(actOnWho(fresh, 'home', players, FACES), firstView(players));
  const full = Array.from({ length: MAX_PLAYERS }, (_, i) => person(`${i}`));
  const last = firstView(full, MAX_PLAYERS - 1);
  assert.equal(actOnWho(last, 'right', full, FACES), last);
});

test('a player can change their name and picture, and be deleted after asking', () => {
  const store = new Store(':memory:');
  const list = new Players(store);
  const [first, second] = [list.add('Ann', 'face1'), list.add('Bob', 'face2')];
  const run = (player: Player, ...actions: Action[]) =>
    actions.reduce<Who | Outcome>(
      (who, action) => actOnWho(who as Who, action, list.list(), FACES),
      editView(player),
    );
  assert.deepEqual(run(second, 'open', 'right', 'open'), { save: { ...second, avatar: 'face3' } });
  assert.deepEqual(run(second, 'down', 'open', 'back'), editView(second, 1));
  assert.deepEqual(run(second, 'down', 'down', 'open', 'open'), editView(second, 2));
  const removal = run(second, 'down', 'down', 'open', 'down', 'open');
  assert.deepEqual(removal, { remove: second });
  const deleting: Who = { view: 'deleting', player: second };
  assert.equal(actOnWho(deleting, 'home', list.list(), FACES), deleting);
  assert.deepEqual(run(first, 'down', 'down', 'open', 'down', 'open'), { remove: first });
  list.save({ ...second, name: 'Bea' });
  assert.equal(list.list()[1].name, 'Bea');
  list.remove(second.id);
  assert.deepEqual(list.list(), [first]);
  assert.throws(() => list.remove('../saves'));
  list.remove(first.id);
  assert.deepEqual(list.list(), []);
  assert.equal(list.add('Cat', 'face3').id, first.id);
  store.close();
});

test('deleting the first player keeps what the others played and saved', () => {
  const store = new Store(':memory:', '/a');
  const players = new Players(store);
  const games = [{ path: '/a/x.sfc' }];
  store.saveRom('/a/x.sfc', 1, 1, { system: 'snes', title: 'X', region: '' });
  const [first, second] = [players.add('Ann', 'mario'), players.add('Bob', 'link')];
  store.markPlayed('/a/x.sfc', 5);
  store.player = second.id;
  store.markPlayed('/a/x.sfc', 9);
  players.remove(first.id);
  assert.deepEqual(players.list(), [second]);
  assert.deepEqual(store.plays(games), { '/a/x.sfc': 9 });
  store.player = first.id;
  assert.deepEqual(store.plays(games), {});
  assert.deepEqual(savesOf('/data', first.id), ['/data/saves', '/data/states']);
  assert.deepEqual(savesOf('/data', second.id), [`/data/players/${second.id}`]);
  store.close();
});
