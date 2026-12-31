import { score, type Details, type Game, type Library, type System } from '../shared.ts';
import { letterOf, type Focus } from './nav.ts';

/** Something the focus can be on. */
export type Item =
  | { kind: 'game'; key: string; game: Game }
  | { kind: 'console'; key: string; system: System }
  | { kind: 'all'; key: string; system: System };

export interface Row {
  name: string;
  items: Item[];
}

const ROW_LIMIT = 20;
const collator = new Intl.Collator('en', { numeric: true });

export const gameItem = (game: Game): Item => ({ kind: 'game', key: game.path, game });

export const bestFirst = (games: Game[]): Game[] =>
  games.toSorted((a, b) => score(b.details) - score(a.details));

/** The games of a console in alphabetical order, with numbers and symbols first. */
export function gamesOf(library: Library, system: System): Game[] {
  const rank = (game: Game): number => (letterOf(game.title) === '#' ? 0 : 1);
  return library.games
    .filter((game) => game.system === system.id)
    .sort((a, b) => rank(a) - rank(b) || collator.compare(a.title, b.title));
}

/** The games that were not there before. Another disc of a game doesn't count. */
export function addedGames(before: Library, after: Library): Game[] {
  const key = ({ system, title }: Game): string => `${system} ${title}`;
  const known = new Set(before.games.map(key));
  return after.games.filter((game) => !known.has(key(game)));
}

/** The start screen: recent games, the consoles, and the best games of each console. */
export function buildRows({ games, systems }: Library): Row[] {
  const recent = games
    .filter((game) => game.lastPlayed)
    .sort((a, b) => b.lastPlayed! - a.lastPlayed!)
    .slice(0, ROW_LIMIT);
  const owned = systems
    .map((system) => ({ system, games: games.filter((game) => game.system === system.id) }))
    .filter((group) => group.games.length > 0);
  const rows: Row[] = [
    { name: 'Recently played', items: recent.map(gameItem) },
    {
      name: 'Consoles',
      items: owned.map(({ system }) => ({ kind: 'console', key: `console:${system.id}`, system })),
    },
    ...owned.map(({ system, games: all }) => {
      const items = bestFirst(all).slice(0, ROW_LIMIT).map(gameItem);
      if (all.length > ROW_LIMIT) items.push({ kind: 'all', key: `all:${system.id}`, system });
      return { name: system.name, items };
    }),
  ];
  return rows.filter((row) => row.items.length > 0);
}

/** Carries the focus over to new rows, staying on the same tile when it is still there. */
export function keepFocus(before: Row[], focus: Focus, after: Row[]): Focus {
  const row = before[focus.row];
  const key = row?.items[focus.columns[focus.row] ?? 0]?.key;
  const columnIn = (r: Row): number => r.items.findIndex((item) => item.key === key);
  const same = after.findIndex((r) => r.name === row?.name && columnIn(r) >= 0);
  const index = Math.max(0, same >= 0 ? same : after.findIndex((r) => columnIn(r) >= 0));
  const columns = after.map((r, i) => {
    if (i === index) return Math.max(0, columnIn(r));
    const old = before.findIndex((b) => b.name === r.name);
    return Math.min(focus.columns[old] ?? 0, r.items.length - 1);
  });
  return { row: index, columns };
}

/** The line of facts about a game. */
export const describe = (game: Game, details: Details | null): string =>
  [
    details?.year,
    details?.publisher,
    details?.genres.slice(0, 2).join(', '),
    details?.rating && `${details.rating.toFixed(1)}/5`,
    game.region,
  ]
    .filter(Boolean)
    .join('  ·  ');
