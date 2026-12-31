import type { SyncCode, SyncedGame } from '../shared.ts';
import { moveChoice } from './nav.ts';
import type { Action } from './repeater.ts';

export type Games = { view: 'games'; games: SyncedGame[]; time: number; index: number };
type One = { view: 'game'; game: SyncedGame; time: number; index: number; before: Games };

/** What the screen of the cloud saves is showing, since when, and where its focus is. */
export type SyncView =
  | { view: 'offer'; index: number }
  | { view: 'starting' }
  | ({ view: 'code' } & SyncCode)
  | { view: 'failed'; problem: string; index: number }
  | Games
  | One
  | { view: 'syncing'; game: SyncedGame }
  | { view: 'replace' | 'delete'; game: SyncedGame; index: number; before: One };

/** What has to be done after an action. */
export type SyncOutcome =
  | { leave: true }
  | { connect: true }
  | { disconnect: true }
  | { sync: SyncedGame }
  | { remove: SyncedGame };

/** What is asked after creating a player. */
export const OFFER: SyncView = { view: 'offer', index: 0 };
export const OFFERED = ['Set up cloud saves', 'Set up later'];
export const FAILED = ['Try again', 'Not now'];
export const REPLACE = ['Keep it', 'Replace it'];
export const DELETE = ['Keep it', 'Delete it'];

/** What can be done with the cloud save of a game. */
export const choicesFor = ({ apart }: SyncedGame): string[] => [
  apart ? 'Replace with the cloud save' : 'Sync now',
  'Delete from the cloud',
];

/** The games with cloud saves, with the focus on one. After them comes the choice to stop. */
export const gamesView = (games: SyncedGame[], index = 0): Games => ({
  ...{ view: 'games', games, time: Date.now() },
  index: Math.min(index, games.length),
});

/** The list with other games, and the focus on what it was on. */
export function withGames(now: Games, games: SyncedGame[]): Games {
  const id = now.games[now.index]?.id;
  const index = games.findIndex((game) => game.id === id);
  return gamesView(games, index < 0 ? games.length : index);
}

function onGames(now: Games, action: Action): SyncView | SyncOutcome {
  const { games, index, time } = now;
  if (action === 'back') return { leave: true };
  if (action === 'open') {
    if (index === games.length) return { disconnect: true };
    return { view: 'game', game: games[index], time, index: 0, before: now };
  }
  if (action !== 'up' && action !== 'down') return now;
  const next = moveChoice(index, action, games.length + 1);
  return next === index ? now : { ...now, index: next };
}

/** What an action does. The same view when it does nothing. */
export function actOnSync(now: SyncView, action: Action): SyncView | SyncOutcome {
  if (now.view === 'syncing') return now;
  if (now.view === 'games') return onGames(now, action);
  if (action === 'back') return 'before' in now ? now.before : { leave: true };
  if (now.view === 'starting' || now.view === 'code') return now;
  if (action === 'open') {
    if (now.view === 'failed' || now.view === 'offer') {
      return now.index === 0 ? { connect: true } : { leave: true };
    }
    const { game } = now;
    if (now.view === 'game') {
      if (now.index === 0 && !game.apart) return { sync: game };
      return { view: now.index === 0 ? 'replace' : 'delete', game, index: 0, before: now };
    }
    if (now.index === 0) return now.before;
    return now.view === 'replace' ? { sync: game } : { remove: game };
  }
  if (action !== 'up' && action !== 'down') return now;
  const index = moveChoice(now.index, action, 2);
  return index === now.index ? now : { ...now, index };
}
