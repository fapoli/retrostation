import type { Player } from '../shared.ts';
import { moveChoice } from './nav.ts';
import type { Action } from './repeater.ts';
import { KEYS, moveOnKeys, press } from './search.ts';

/** The keyboard for the name, which ends in "done" instead of "clear". */
export const NAME_KEYS = [...KEYS.slice(0, -1), 'done'];
export const AVATAR_COLUMNS = 7;
export const MAX_PLAYERS = 5;
const NAME_LENGTH = 12;

/** What the screen of the players is showing, and where its focus is. */
export type Who =
  | { view: 'people'; index: number }
  | { view: 'name'; name: string; key: number; player?: Player }
  | { view: 'avatar'; name: string; index: number; player?: Player }
  | { view: 'edit'; player: Player; index: number }
  | { view: 'delete'; player: Player; index: number }
  | { view: 'deleting'; player: Player };

/** What has to be done after an action. */
export type Outcome =
  | { choose: Player }
  | { create: { name: string; avatar: string } }
  | { save: Player }
  | { remove: Player }
  | { leave: true };

export const EDITS = ['Change picture', 'Change name', 'Delete profile'];
export const DELETES = ['Keep it', 'Delete it'];

export const editView = (player: Player, index = 0): Who => ({ view: 'edit', player, index });

export const firstView = (players: Player[], index = 0): Who =>
  players.length > 0
    ? { view: 'people', index: Math.max(0, index) }
    : { view: 'name', name: '', key: 0 };

/** The name with every word starting with a capital letter. */
export const withName = (who: Who & { view: 'name' }, name: string, key = who.key): Who => ({
  ...who,
  key,
  name: name.slice(0, NAME_LENGTH).replace(/(^|\s)\p{L}/gu, (start) => start.toUpperCase()),
});

function onPeople(who: Who & { view: 'people' }, action: Action, players: Player[]): Who | Outcome {
  if (action === 'back' || action === 'home') return { leave: true };
  if (action === 'open') {
    const player = players[who.index];
    return player ? { choose: player } : { view: 'name', name: '', key: 0 };
  }
  if (action !== 'left' && action !== 'right') return who;
  const count = Math.min(MAX_PLAYERS, players.length) + (players.length < MAX_PLAYERS ? 1 : 0);
  const index = moveChoice(who.index, action, count);
  return index === who.index ? who : { ...who, index };
}

function onName(who: Who & { view: 'name' }, action: Action, players: Player[]): Who | Outcome {
  const { name, key } = who;
  if (action === 'back') {
    if (who.player) return editView(who.player, 1);
    return players.length > 0 ? { view: 'people', index: players.length } : who;
  }
  if (action === 'delete') return name ? withName(who, press(name, 'delete')) : who;
  if (action === 'open') {
    if (key >= 0 && NAME_KEYS[key] !== 'done') return withName(who, press(name, NAME_KEYS[key]));
    if (!name.trim()) return who;
    if (who.player) return { save: { ...who.player, name: name.trim() } };
    return { view: 'avatar', name: name.trim(), index: 0 };
  }
  if (!['up', 'down', 'left', 'right'].includes(action)) return who;
  if (key < 0) return { ...who, key: 0 };
  const next = moveOnKeys(key, action as 'up');
  return next === 'results' || next === key ? who : { ...who, key: next };
}

function onAvatar(who: Who & { view: 'avatar' }, action: Action, avatars: string[]): Who | Outcome {
  const { name, index, player } = who;
  if (action === 'back' && player) return editView(player);
  if (action === 'back') return { view: 'name', name, key: NAME_KEYS.length - 1 };
  if (action === 'open') {
    const avatar = avatars[index];
    if (!avatar) return who;
    return player ? { save: { ...player, avatar } } : { create: { name, avatar } };
  }
  const column = index % AVATAR_COLUMNS;
  let next = index;
  if (action === 'left' && column > 0) next--;
  if (action === 'right' && column < AVATAR_COLUMNS - 1) next++;
  if (action === 'up') next -= AVATAR_COLUMNS;
  if (action === 'down') next += AVATAR_COLUMNS;
  return next === index || next < 0 || next >= avatars.length ? who : { ...who, index: next };
}

function onEdit(who: Who & { view: 'edit' }, action: Action, avatars: string[]): Who | Outcome {
  const { player, index } = who;
  if (action === 'back') return { leave: true };
  if (action === 'open') {
    const { name, avatar } = player;
    if (index === 0) {
      return { view: 'avatar', name, player, index: Math.max(0, avatars.indexOf(avatar)) };
    }
    if (index === 1) return { view: 'name', name, player, key: 0 };
    return { view: 'delete', player, index: 0 };
  }
  if (action !== 'up' && action !== 'down') return who;
  const next = moveChoice(index, action, EDITS.length);
  return next === index ? who : { ...who, index: next };
}

function onDelete(who: Who & { view: 'delete' }, action: Action): Who | Outcome {
  const { player, index } = who;
  if (action === 'back') return editView(player, 2);
  if (action === 'open') return index === 1 ? { remove: player } : editView(player, 2);
  if (action !== 'up' && action !== 'down') return who;
  const next = moveChoice(index, action, DELETES.length);
  return next === index ? who : { ...who, index: next };
}

/** What an action does. The same view when it does nothing. */
export function actOnWho(
  who: Who,
  action: Action,
  players: Player[],
  /** The ids of the avatars. */
  avatars: string[],
): Who | Outcome {
  if (who.view === 'deleting') return who;
  if (who.view === 'people') return onPeople(who, action, players);
  if (action === 'home') return players.length > 0 ? firstView(players) : who;
  if (who.view === 'name') return onName(who, action, players);
  if (who.view === 'edit') return onEdit(who, action, avatars);
  if (who.view === 'delete') return onDelete(who, action);
  return onAvatar(who, action, avatars);
}
