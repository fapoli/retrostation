import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Action } from '../src/renderer/repeater.ts';
import { actOnSync, gamesView, OFFER, withGames, type SyncView } from '../src/renderer/sync.ts';

const mario = { id: 'mario', title: 'Mario', console: 'Nintendo 64', at: 1, apart: false };
const zelda = { id: 'zelda', title: 'Zelda', console: 'Nintendo 64', at: 1, apart: true };
const list = gamesView([mario, zelda]);
/** What comes out of several actions in a row. */
const after = (...actions: Action[]) =>
  actions.reduce((now, action) => actOnSync(now as SyncView, action), list as object);

test('syncs a game by hand', () => {
  assert.deepEqual(after('open', 'open'), { sync: mario });
  assert.deepEqual(after('open', 'back'), list);
});

test('a save that is apart is only replaced after confirming it', () => {
  const game = after('down', 'open');
  assert.equal(actOnSync(actOnSync(game as SyncView, 'open') as SyncView, 'open'), game);
  assert.deepEqual(after('down', 'open', 'open', 'down', 'open'), { sync: zelda });
});

test('a cloud save is only deleted after confirming it', () => {
  const game = after('open', 'down');
  assert.equal(actOnSync(actOnSync(game as SyncView, 'open') as SyncView, 'back'), game);
  assert.deepEqual(after('open', 'down', 'open', 'down', 'open'), { remove: mario });
});

test('stops syncing only after the last game', () => {
  assert.deepEqual(after('down', 'down', 'down', 'open'), { disconnect: true });
  assert.deepEqual(actOnSync(gamesView([]), 'open'), { disconnect: true });
});

test('offers cloud saves to a new player, who can leave it for later', () => {
  assert.deepEqual(actOnSync(OFFER, 'open'), { connect: true });
  assert.deepEqual(actOnSync(actOnSync(OFFER, 'down') as SyncView, 'open'), { leave: true });
});

test('keeps the focus while the games arrive', () => {
  assert.equal(withGames(list, [zelda, mario]).index, 1);
  assert.equal(withGames(gamesView([]), [zelda, mario]).index, 2);
});
