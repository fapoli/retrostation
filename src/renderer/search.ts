import type { Game, Library } from '../shared.ts';
import { bestFirst } from './model.ts';
import type { Move } from './nav.ts';

export const KEY_COLUMNS = 6;
export const RESULT_COLUMNS = 4;
const RESULT_LIMIT = 60;

/** The on-screen keyboard: letters and digits, then a last row of three wide keys. */
export const KEYS = [...'abcdefghijklmnopqrstuvwxyz1234567890', 'space', 'delete', 'clear'];
const WIDE_ROW = KEYS.length - 3;
const KEYS_PER_WIDE = KEY_COLUMNS / 3;

export interface Search {
  query: string;
  results: Game[];
  /** Whether the focus is on the results or on the keyboard. */
  onResults: boolean;
  /** The focused key, or -1 after typing on a real keyboard. */
  key: number;
  index: number;
}

const ROMAN = ['', '', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];

/** Lower case words without accents or punctuation, each after a space. */
function plain(text: string): string {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return ` ${words.join(' ')}`;
}

const withDigits = (text: string): string =>
  text.replace(/[a-z]+/g, (word) => (ROMAN.includes(word) ? `${ROMAN.indexOf(word)}` : word));

interface Entry {
  game: Game;
  titles: string[];
  others: string[];
}

const forms = (name: string): string[] => {
  const text = plain(name);
  return [...new Set([text, withDigits(text), text.replace(/^ the /, ' ')])];
};

/** Prepares the games of a library for searching, the best ones first. */
export const buildIndex = ({ games }: Library): Entry[] =>
  bestFirst(games).map((game) => ({
    game,
    titles: forms(game.title),
    others: game.otherNames.flatMap(forms),
  }));

const indexes = new WeakMap<Library, Entry[]>();
function indexOf(library: Library): Entry[] {
  const index = indexes.get(library) ?? buildIndex(library);
  indexes.set(library, index);
  return index;
}

/** How well a game matches, from 0 for the best, or -1 when it does not. */
function rank({ titles, others }: Entry, query: string, joined: string): number {
  if (titles.some((title) => title.startsWith(query))) return 0;
  if (titles.some((title) => title.includes(query))) return 1;
  if (others.some((name) => name.startsWith(query))) return 2;
  if (joined.length < 3) return -1;
  if (titles.some((title) => title.replaceAll(' ', '').includes(joined))) return 3;
  return others.some((name) => name.includes(query)) ? 4 : -1;
}

/** The games that match: titles that start with the text, then words in them, then the rest. */
export function find(entries: Entry[], text: string): Game[] {
  const query = plain(text);
  if (query === ' ') return entries.slice(0, RESULT_LIMIT).map(({ game }) => game);
  const joined = query.replaceAll(' ', '');
  const groups: Game[][] = [[], [], [], [], []];
  for (const entry of entries) groups[rank(entry, query, joined)]?.push(entry.game);
  return groups.flat().slice(0, RESULT_LIMIT);
}

export const openSearch = (library: Library): Search => ({
  query: '',
  results: find(indexOf(library), ''),
  onResults: false,
  key: 0,
  index: 0,
});

/** The search with another text. */
export function setQuery(search: Search, library: Library, query: string): Search {
  if (query === search.query) return search;
  return { ...search, query, results: find(indexOf(library), query), index: 0 };
}

/** The search over a library that changed, with the focus on the same game. */
export function refresh(search: Search, library: Library): Search {
  const results = find(indexOf(library), search.query);
  const path = search.results[search.index]?.path;
  const same = results.findIndex((game) => game.path === path);
  return { ...search, results, index: Math.max(0, same), onResults: search.onResults && same >= 0 };
}

/** The text after pressing a key of the on-screen keyboard. */
export function press(query: string, key: string): string {
  if (key === 'clear') return '';
  if (key === 'delete') return query.slice(0, -1);
  if (key === 'space') return query && !query.endsWith(' ') ? `${query} ` : query;
  return query + key;
}

export function moveOnKeys(key: number, action: Move): number | 'results' {
  if (key < 0) return action === 'left' || action === 'up' ? 0 : 'results';
  const wide = key >= WIDE_ROW;
  const column = wide ? key - WIDE_ROW : key % KEY_COLUMNS;
  const last = wide ? 2 : KEY_COLUMNS - 1;
  if (action === 'left') return column > 0 ? key - 1 : key;
  if (action === 'right') return column < last ? key + 1 : 'results';
  if (action === 'pageRight') return 'results';
  if (action === 'up') {
    if (wide) return WIDE_ROW - KEY_COLUMNS + column * KEYS_PER_WIDE;
    return key < KEY_COLUMNS ? key : key - KEY_COLUMNS;
  }
  if (action !== 'down' || wide) return key;
  const below = key + KEY_COLUMNS;
  return below < WIDE_ROW ? below : WIDE_ROW + Math.floor(column / KEYS_PER_WIDE);
}

/** Moves over the keyboard and the results, which are side by side. */
export function moveInSearch(search: Search, action: Move): Search {
  const { results, index } = search;
  if (!search.onResults) {
    const key = moveOnKeys(search.key, action);
    if (key === 'results') return results.length > 0 ? { ...search, onResults: true } : search;
    return key === search.key ? search : { ...search, key };
  }
  const toKeys = { ...search, onResults: false, key: Math.max(0, search.key) };
  if (action === 'pageLeft' || (action === 'left' && index % RESULT_COLUMNS === 0)) return toKeys;
  const last = results.length - 1;
  const row = Math.floor(index / RESULT_COLUMNS);
  const next = {
    left: index - 1,
    right: Math.min(last, index + 1),
    up: row > 0 ? index - RESULT_COLUMNS : index,
    down: row < Math.floor(last / RESULT_COLUMNS) ? Math.min(last, index + RESULT_COLUMNS) : index,
    pageRight: Math.min(last, index + 2 * RESULT_COLUMNS),
  }[action];
  return next === index ? search : { ...search, index: next };
}
