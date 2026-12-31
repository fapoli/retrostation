import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Player } from '../shared.ts';
import type { Store } from './store.ts';

const SETTING = 'players';

/** The first player is the one whose games were saved before there were players. */
export const FIRST = '';

/** Where the games of a player are saved. */
export const folderOf = (data: string, id: string): string =>
  id === FIRST ? data : join(data, 'players', id);

/** The folders that only have the saved games of a player. */
export const savesOf = (data: string, id: string): string[] =>
  id === FIRST ? [join(data, 'saves'), join(data, 'states')] : [folderOf(data, id)];

/** The people who play here. */
export class Players {
  private store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  list(): Player[] {
    return JSON.parse(this.store.setting(SETTING) ?? '[]') as Player[];
  }

  add(name: string, avatar: string): Player {
    const players = this.list();
    const player = { id: players.length === 0 ? FIRST : randomUUID(), name, avatar };
    this.store.saveSetting(SETTING, JSON.stringify([...players, player]));
    return player;
  }

  save({ id, name, avatar }: Player): void {
    const players = this.list().map((one) => (one.id === id ? { id, name, avatar } : one));
    this.store.saveSetting(SETTING, JSON.stringify(players));
  }

  /** Forgets a player and what they played. */
  remove(id: string): void {
    const players = this.list();
    if (!players.some((player) => player.id === id)) throw new Error('No such player.');
    this.store.saveSetting(SETTING, JSON.stringify(players.filter((player) => player.id !== id)));
    this.store.forgetPlays(id);
  }
}
