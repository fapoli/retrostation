import type { Network, Wifi } from '../shared.ts';
import { moveChoice } from './nav.ts';
import type { Action } from './repeater.ts';
import { KEY_COLUMNS, moveOnKeys, press } from './search.ts';

const LETTERS = [...'abcdefghijklmnopqrstuvwxyz1234567890'];
const SYMBOLS = [...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~', 'space'];

/** The keyboards for passwords. The first of the wide keys changes to the next one. */
export const PASSWORD_KEYS = [
  [...LETTERS, 'ABC', 'delete', 'done'],
  [...LETTERS.map((key) => key.toUpperCase()), '#+=', 'delete', 'done'],
  [...SYMBOLS, 'abc', 'delete', 'done'],
];
/** The position of the wide keys, which is the same in all of them. */
const WIDE_ROW = LETTERS.length;
const SHORTEST = 8;
const LONGEST = 63;

/** The longest wait for a connection that is on its way, in milliseconds. */
const COMING = 5000;
const EVERY = 300;

/** Whether the Wi-Fi has to be chosen, once it is known that no connection is on its way. */
export async function needsWifi(ask: () => Promise<Network | null>): Promise<boolean> {
  const start = Date.now();
  for (;;) {
    const now = await ask();
    if (!now?.hasWifi || now.by) return false;
    if (!now.connecting || Date.now() - start > COMING) return true;
    await new Promise((resolve) => setTimeout(resolve, EVERY));
  }
}

/** What the screen of the Wi-Fi is showing, and where its focus is. */
export type WifiView =
  | { view: 'ask'; index: number }
  | { view: 'list'; index: number; problem: string }
  | { view: 'known'; wifi: Wifi; index: number }
  | {
      view: 'password';
      name: string;
      password: string;
      keys: number;
      key: number;
      problem: string;
    }
  | { view: 'joining'; name: string };

/** What has to be done after an action. */
export type WifiOutcome =
  { join: string; password: string | null } | { forget: string } | { leave: true };

/** What is asked the first time, before the networks. */
export const ASK: WifiView = { view: 'ask', index: 0 };
export const ASKED = ['Set up Wi-Fi', 'Set up later'];

export const listView = (index = 0, problem = ''): WifiView => ({ view: 'list', index, problem });

/** The list with the focus on a network. */
export const listOn = (name: string, list: Wifi[], problem = ''): WifiView =>
  listView(
    Math.max(
      0,
      list.findIndex((wifi) => wifi.name === name),
    ),
    problem,
  );

export const passwordView = (name: string, password = '', problem = ''): WifiView => ({
  ...{ view: 'password', name, password, problem },
  ...{ keys: 0, key: 0 },
});

/** What can be done with a network that the computer remembers. */
export const choicesFor = (wifi: Wifi): string[] =>
  wifi.connected ? ['Stay connected', 'Forget it'] : ['Connect', 'Forget it'];

/** The key at a position, which skips the hole that the wide keys leave in the symbols. */
const keyAt = (keys: number, key: number): string =>
  key >= WIDE_ROW ? PASSWORD_KEYS[keys].slice(-3)[key - WIDE_ROW] : PASSWORD_KEYS[keys][key];

/** The place in the keyboard of the key at a position. */
export const placeOf = (keys: number, key: number): number =>
  key >= WIDE_ROW ? PASSWORD_KEYS[keys].length - 3 + key - WIDE_ROW : key;

export const withPassword = (
  view: WifiView & { view: 'password' },
  password: string,
  key = view.key,
): WifiView => ({ ...view, key, problem: '', password: password.slice(0, LONGEST) });

function onPassword(
  view: WifiView & { view: 'password' },
  action: Action,
  list: Wifi[],
): WifiView | WifiOutcome {
  const { name, password, keys, key } = view;
  if (action === 'back') {
    return listOn(name, list);
  }
  if (action === 'delete') {
    return password ? withPassword(view, press(password, 'delete')) : view;
  }
  if (action === 'open') {
    const pressed = key < 0 ? 'done' : keyAt(keys, key);
    if (key === WIDE_ROW) return { ...view, keys: (keys + 1) % PASSWORD_KEYS.length };
    if (pressed === 'space') return withPassword(view, `${password} `);
    if (pressed !== 'done') return withPassword(view, press(password, pressed));
    if (password.length >= SHORTEST) return { join: name, password };
    return { ...view, problem: `It has at least ${SHORTEST} characters.` };
  }
  if (!['up', 'down', 'left', 'right'].includes(action)) return view;
  if (key < 0) return { ...view, key: 0 };
  let next = moveOnKeys(key, action as 'up');
  if (next === 'results') return view;
  const last = SYMBOLS.length - 1;
  if (PASSWORD_KEYS[keys][0] === SYMBOLS[0] && next > last && next < WIDE_ROW) {
    next = action === 'down' && key % KEY_COLUMNS > (last % KEY_COLUMNS) + 1 ? WIDE_ROW + 2 : last;
  }
  return next === key ? view : { ...view, key: next };
}

/** What an action does. The same view when it does nothing. */
export function actOnWifi(
  view: WifiView,
  action: Action,
  list: Wifi[],
  first = false,
): WifiView | WifiOutcome {
  if (view.view === 'joining') return view;
  if (view.view === 'password') return onPassword(view, action, list);
  if (view.view === 'ask') {
    if (action === 'open') return view.index === 0 ? listView() : { leave: true };
    if (action !== 'up' && action !== 'down') return view;
    const next = moveChoice(view.index, action, ASKED.length);
    return next === view.index ? view : { ...view, index: next };
  }
  if (view.view === 'known') {
    const { wifi, index } = view;
    if (action === 'back') {
      return listOn(wifi.name, list);
    }
    if (action === 'open') {
      if (index === 1) return { forget: wifi.name };
      return wifi.connected ? { leave: true } : { join: wifi.name, password: null };
    }
    if (action !== 'up' && action !== 'down') return view;
    const next = moveChoice(index, action, choicesFor(wifi).length);
    return next === index ? view : { ...view, index: next };
  }
  if (action === 'back') return first ? ASK : { leave: true };
  if (action === 'open') {
    const wifi = list[view.index];
    if (!wifi) return view;
    if (wifi.known) return { view: 'known', wifi, index: 0 };
    return wifi.locked ? passwordView(wifi.name) : { join: wifi.name, password: null };
  }
  if (action !== 'up' && action !== 'down') return view;
  const next = Math.max(0, moveChoice(view.index, action, list.length));
  return next === view.index ? view : { ...view, index: next, problem: '' };
}
