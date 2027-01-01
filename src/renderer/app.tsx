import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type {
  Api,
  Avatar,
  Game,
  Library,
  Player,
  Sync,
  SyncedGame,
  System,
  Wifi,
} from '../shared.ts';
import { Backdrop, Banner } from './components/Banner.tsx';
import { Clock } from './components/Clock.tsx';
import { Headphones } from './components/Headphones.tsx';
import { COLUMNS, ConsolePage } from './components/ConsolePage.tsx';
import {
  menuOf,
  OffButton,
  offMenuOf,
  PlayerMenu,
  type MenuItem,
  type OffMenu,
} from './components/Power.tsx';
import { Waiting, type Wait } from './components/Waiting.tsx';
import { Home } from './components/Home.tsx';
import { NetworkIcon } from './components/NetworkIcon.tsx';
import { EmptyScreen } from './components/EmptyScreen.tsx';
import { Fade } from './components/Fade.tsx';
import { GamepadScreen } from './components/GamepadScreen.tsx';
import { Notices } from './components/Notices.tsx';
import { SearchScreen } from './components/SearchScreen.tsx';
import { Splash } from './components/Splash.tsx';
import { SyncScreen } from './components/SyncScreen.tsx';
import { Waking } from './components/Waking.tsx';
import { ConsoleLogo } from './components/Tile.tsx';
import { Face, WhoScreen } from './components/WhoScreen.tsx';
import { WifiScreen } from './components/WifiScreen.tsx';
import { setDetails } from './details.ts';
import { loadPhotos } from './photos.ts';
import { useMissingGamepad, useWaking } from './gamepad.ts';
import { useHeadphones } from './headphones.ts';
import { tick, useInput, type Step } from './input.ts';
import { enterGame, leaveGame } from './launch.ts';
import {
  addedGames,
  buildRows,
  gameItem,
  gamesOf,
  keepFocus,
  type Item,
  type Row,
} from './model.ts';
import { move, moveInGrid, type Focus, type Move, moveChoice } from './nav.ts';
import { KEYS, moveInSearch, openSearch, press, refresh, setQuery, type Search } from './search.ts';
import { useNetwork } from './network.ts';
import type { Action } from './repeater.ts';
import { useRest } from './rest.ts';
import { watchSelect } from './select.ts';
import { play, toggleMute } from './sound.ts';
import { actOnSync, gamesView, OFFER, withGames, type SyncView } from './sync.ts';
import { actOnWho, editView, firstView, withName, type Who } from './who.ts';
import {
  actOnWifi,
  ASK,
  listOn,
  listView,
  needsWifi,
  passwordView,
  withPassword,
  type WifiView,
} from './wifi.ts';

/** How long the focus has to rest on a tile before the banner follows it. */
const REST = 110;
const PAGE_EXIT = 240;
/** Time after a screen changes, or after a press that was too early, when nothing can be opened. */
const SETTLE = 600;
/** The same for the keyboards, where pressing quickly is typing. */
const SETTLE_KEYS = 250;
/** How long the chosen player is seen before their games, in milliseconds. */
const CHOSEN = 320;

/** Waits until what was just changed is on the screen. */
const painted = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const NOTICE_TIME = 9000;
const OFF_CLOSED: OffMenu = { focused: null, open: false, index: 0 };
/** How often to look for Wi-Fi networks while choosing one. */
const WIFI_TIME = 6000;
/** How long a game can take to be ready before saying so, in milliseconds. */
const READY_SOON = 350;
/** How long the goodbye is seen before the computer starts to turn off. */
const GOODBYE = 2500;
/** How long a menu takes to close before what was chosen in it, as in the styles. */
const MENU_CLOSES = 200;
/** How long the light takes to go dark after updating, a bit more than in the styles. */
const DARKENS = 900;
/** The least that it says that a player is being deleted. */
const DELETING = 2500;
/** The same for syncing a game by hand. */
const SYNCING = 900;

const api = window.retrostation;

interface Page {
  system: System;
  games: Game[];
  index: number;
}

interface State {
  library: Library;
  rows: Row[];
  focus: Focus;
  page: Page | null;
  search: Search | null;
}

/** What the focus is on under the search. */
function browsedItem({ rows, focus, page }: State): Item | null {
  if (page) return page.games[page.index] ? gameItem(page.games[page.index]) : null;
  return rows[focus.row]?.items[focus.columns[focus.row] ?? 0] ?? null;
}

function focusedItem(state: State): Item | null {
  const { search } = state;
  if (!search) return browsedItem(state);
  const game = search.onResults ? search.results[search.index] : null;
  return game ? gameItem(game) : null;
}

/** The color of the light: the one of who is chosen, or of the avatar under the focus. */
function colorOf(
  { open, now }: { open: boolean; now: Who },
  players: Player[],
  player: Player | null,
  avatars: Avatar[],
): string | undefined {
  const color = (one: Player | null | undefined): string | undefined =>
    avatars.find(({ id }) => id === one?.avatar)?.color;
  if (!open) return color(player);
  if (now.view === 'people') return color(players[now.index]);
  return now.view === 'avatar' ? avatars[now.index]?.color : color(now.player);
}

/** The state after the games changed, with the focus where it was. */
function withLibrary(state: State | null, library: Library): State {
  const rows = buildRows(library);
  const focus = keepFocus(state?.rows ?? [], state?.focus ?? { row: 0, columns: [] }, rows);
  const search = state?.search ? refresh(state.search, library) : null;
  if (!state?.page) return { library, rows, focus, page: null, search };
  const { system, index, games: before } = state.page;
  const games = gamesOf(library, system);
  const same = games.findIndex((game) => game.path === before[index]?.path);
  const at = same >= 0 ? same : Math.min(index, games.length - 1);
  const page = games.length > 0 ? { system, games, index: at } : null;
  return { library, rows, focus, page, search };
}

function moved(state: State, action: Move): State {
  const { page, rows, focus, search } = state;
  if (search) {
    const next = moveInSearch(search, action);
    return next === search ? state : { ...state, search: next };
  }
  if (page) {
    const titles = page.games.map((game) => game.title);
    const index = moveInGrid(page.index, action, titles, COLUMNS);
    return index === page.index ? state : { ...state, page: { ...page, index } };
  }
  const next = move(
    focus,
    action,
    rows.map((row) => row.items.length),
  );
  const same =
    next.row === focus.row && (next.columns[next.row] ?? 0) === (focus.columns[focus.row] ?? 0);
  return same ? state : { ...state, focus: next };
}

/** The games whose pictures are needed, the closest to the focus first. */
function wantedArt({ page, rows, focus, search }: State): string[] {
  if (search) {
    const { results, index } = search;
    return [...results.slice(index), ...results.slice(0, index)].map((game) => game.path);
  }
  if (page) {
    const row = Math.floor(page.index / COLUMNS);
    const near = page.games.slice(Math.max(0, row - 2) * COLUMNS, (row + 5) * COLUMNS);
    return [page.games[page.index], ...near].filter(Boolean).map((game) => game.path);
  }
  return rows
    .flatMap((row, r) =>
      row.items.flatMap((item, i) => {
        const distance = Math.abs(i - (focus.columns[r] ?? 0)) + 2 * Math.abs(r - focus.row);
        return item.kind === 'game' ? [{ path: item.game.path, distance }] : [];
      }),
    )
    .sort((a, b) => a.distance - b.distance)
    .map(({ path }) => path);
}

function useViewport(): string {
  const read = (): string => `${innerWidth}x${innerHeight}`;
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = (): void => setSize(read());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return size;
}

/** How long the question about the gamepad takes to cover everything, in milliseconds. */
const COVERED = 400;

/** The value once it has stopped changing for a moment. */
function useRested<T>(value: T): T {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setRested(value), REST);
    return () => clearTimeout(timer);
  }, [value]);
  return rested;
}

function App() {
  const [state, setState] = useState<State | null>(null);
  const [closing, setClosing] = useState<Page | null>(null);
  const [playing, setPlaying] = useState(false);
  const [splash, setSplash] = useState<'on' | 'leaving' | 'done'>('on');
  const leaveSplash = useCallback(() => setSplash('leaving'), []);
  const endSplash = useCallback(() => setSplash('done'), []);
  const [notice, setNotice] = useState({ text: '', sticky: false });
  /** The names of the games installed just now. */
  const [installed, setInstalled] = useState<string[]>([]);
  const covers = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState({ open: false, index: 0 });
  /** What the focus is on above the games. */
  const [top, setTop] = useState<'search' | 'headphones' | 'player' | 'wifi' | null>(null);
  const { volume, open: tuning, setOpen: setTuning, tune } = useHeadphones();
  const [waiting, setWaiting] = useState<Wait>({ open: false, text: '' });
  const [download, setDownload] = useState<{ what: string; percent: number } | null>(null);
  const [updating, setUpdating] = useState(false);
  /** Whether there is something to update. */
  const [canUpdate, setCanUpdate] = useState(false);
  const offered = useRef(false);
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  /** Who is playing. It is asked again after sleeping. */
  const [player, setPlayer] = useState<Player | null>(null);
  const [who, setWho] = useState<{ open: boolean; now: Who; chosen?: boolean }>({
    open: true,
    now: firstView([]),
  });
  /** The button that turns off, over the question of who is playing. */
  const [off, setOff] = useState(OFF_CLOSED);
  const [wifi, setWifi] = useState<{ open: boolean; now: WifiView }>({
    open: false,
    now: listView(),
  });
  /** The Wi-Fi networks in reach, once they are known. */
  const [wifis, setWifis] = useState<Wifi[] | null>(null);
  /** How the saves of the player are synced, or null when they can't be. */
  const [synced, setSynced] = useState<Sync | null>(null);
  const [sync, setSync] = useState<{ open: boolean; now: SyncView }>({
    open: false,
    now: { view: 'starting' },
  });
  /** The players with cloud saves. */
  const [clouds, setClouds] = useState<string[]>([]);
  /** Where the focus was in the list of cloud saves. */
  const place = useRef(0);
  /** Whether cloud saves are being offered to a new player, before showing the games. */
  const offering = useRef(false);
  /** Which time a code was asked for, so that one that comes late is not shown. */
  const asked = useRef(0);
  const [network, lookAtNetwork] = useNetwork(!playing);
  const waking = useWaking();
  const asking = useMissingGamepad(!playing && !waiting.open && !waking);
  const covered = splash === 'on' || waking || asking;
  /** The player whose games are on the screen. */
  const loaded = useRef<string | null>(null);
  const choosing = useRef(false);
  const shownWifis = useRef<Wifi[] | null>(null);
  const main = useRef<HTMLElement>(null);
  const current = useRef(state);
  const viewport = useViewport();

  const update = useCallback((next: State): void => {
    current.current = next;
    setState(next);
  }, []);

  const rescan = useCallback(async (): Promise<void> => {
    try {
      const library = await api.scan();
      loadPhotos(library.systems);
      for (const game of library.games) setDetails(game.path, game.details);
      const added = current.current ? addedGames(current.current.library, library) : [];
      if (added.length > 0) {
        const titles = added.map((game) => game.title);
        setInstalled((before) => [...new Set([...before, ...titles])]);
      }
      update(withLibrary(current.current, library));
    } catch (error) {
      const text = `The game folders could not be read. ${(error as Error).message}`;
      setNotice({ text, sticky: false });
    }
  }, [update]);

  /** Closes what is open and asks who is playing, as if it had just been turned on. */
  const startOver = useCallback((): void => {
    setMenu((now) => ({ ...now, open: false }));
    setTop(null);
    setOff(OFF_CLOSED);
    setPlayer(null);
    setWifi((now) => ({ ...now, open: false }));
    offering.current = false;
    setSync((now) => ({ ...now, open: false }));
  }, []);

  /** A gamepad that is turned on brings back the question of who is playing. */
  const due = useRef(false);
  useEffect(() => {
    const ask = (): void => {
      due.current = false;
      startOver();
      const index = players?.findIndex(({ id }) => id === player?.id);
      setWho({ open: true, now: firstView(players ?? [], index) });
    };
    if (!asking) {
      if (due.current) ask();
      return;
    }
    document.documentElement.style.setProperty('--after', '0.3s');
    if (!player) return;
    due.current = true;
    const timer = setTimeout(ask, COVERED);
    return () => clearTimeout(timer);
  }, [asking, player, players, startOver]);
  useEffect(() => {
    if (waking) document.documentElement.style.setProperty('--after', '0s');
  }, [waking]);

  useEffect(() => {
    api.onDetails(setDetails);
    api.onChanged(() => void rescan());
    api.onProgress((what, percent) => setDownload(percent < 100 ? { what, percent } : null));
    api.onUpdating(setUpdating);
    api.onUpdate(() => {
      setCanUpdate(true);
      if (offered.current) return;
      offered.current = true;
      setMenu((now) => (now.open ? { ...now, index: now.index + 1 } : now));
    });
    void api.sync().then(setSynced);
    const lookAtClouds = async (): Promise<void> => setClouds(await api.syncedPlayers());
    void lookAtClouds();
    api.onSync((next) => {
      setSynced(next);
      void lookAtClouds();
      const { connected, problem } = next;
      if (problem) {
        setSync((before) =>
          before.open && before.now.view === 'code'
            ? { open: true, now: { view: 'failed', problem, index: 0 } }
            : before,
        );
      }
      if (!connected) return;
      if (offering.current) {
        offering.current = false;
        setSync((before) => ({ ...before, open: false }));
        setWho((before) => ({ ...before, open: false }));
        return setNotice({ text: 'Your saves sync with Google Drive.', sticky: false });
      }
      void api.syncedGames().then((games) =>
        setSync((before) => {
          if (!before.open) return before;
          if (before.now.view === 'code') return { open: true, now: gamesView(games) };
          return before.now.view === 'games'
            ? { open: true, now: withGames(before.now, games) }
            : before;
        }),
      );
    });
    api.onAwake(() => {
      setWaiting((now) => ({ ...now, open: false }));
      startOver();
      setWho(({ now }) => ({ now, open: true }));
    });
    api.onNotice((text, sticky) => setNotice({ text, sticky }));
    void rescan();
  }, [rescan, startOver]);

  useEffect(() => {
    const load = async (): Promise<void> => setAvatars(await api.avatars());
    api.onAvatars(() => void load());
    void load();
    void api.players().then(async (list) => {
      if (list.length === 0 && (await needsWifi(api.network).catch(() => false))) {
        setWifi({ open: true, now: ASK });
      }
      setPlayers(list);
      setWho({ open: true, now: firstView(list) });
    });
  }, []);

  useEffect(() => {
    if (!notice.text) return;
    play('notice');
    if (notice.sticky) return;
    const timer = setTimeout(() => setNotice({ text: '', sticky: false }), NOTICE_TIME);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (installed.length === 0) return;
    play('notice');
    const timer = setTimeout(() => setInstalled([]), NOTICE_TIME);
    return () => clearTimeout(timer);
  }, [installed]);

  useEffect(() => (playing ? watchSelect(api.tapSelect) : undefined), [playing]);

  const resting = useRested(state);
  useEffect(() => {
    if (resting) api.wantArt(wantedArt(resting));
  }, [resting]);

  /** Makes the zoom between screens grow out of the focused tile. */
  const aimZoom = (): void => {
    const box = main.current?.getBoundingClientRect();
    const tile = document.querySelector('.home .tile.focused')?.getBoundingClientRect();
    if (!box || !tile) return;
    const x = tile.left + tile.width / 2 - box.left;
    const y = tile.top + tile.height / 2 - box.top;
    main.current!.style.setProperty('--origin', `${x}px ${y}px`);
  };

  const launch = async (game: Game): Promise<void> => {
    setPlaying(true);
    const { name } = current.current!.library.systems.find((system) => system.id === game.system)!;
    const text = `Preparing ${name}…`;
    const late = setTimeout(() => setWaiting({ open: true, text }), READY_SOON);
    const missing = await api.prepare(game.path);
    clearTimeout(late);
    setWaiting({ open: false, text });
    if (missing) {
      setPlaying(false);
      return setNotice({ text: missing, sticky: false });
    }
    play('launch');
    await enterGame(covers.current!);
    const { error, lastPlayed } = await api.launch(game.path);
    const now = current.current;
    if (now && !error) {
      const games = now.library.games.map((g) => (g.path === game.path ? { ...g, lastPlayed } : g));
      flushSync(() => update(withLibrary(now, { ...now.library, games })));
    }
    if (error) setNotice({ text: error, sticky: false });
    play('return');
    await leaveGame(covers.current!);
    setPlaying(false);
  };

  const open = (now: State): void => {
    const item = focusedItem(now);
    if (item?.kind === 'game') return void launch(item.game);
    if (!item) return;
    aimZoom();
    play('open');
    setClosing(null);
    const { system } = item;
    update({ ...now, page: { system, games: gamesOf(now.library, system), index: 0 } });
  };

  const type = (now: State, query: string, physical = false): void => {
    if (!now.search) return;
    const next = setQuery(now.search, now.library, query);
    if (next === now.search) return;
    play(query.length < now.search.query.length ? 'delete' : 'type');
    const place = physical ? { onResults: false, key: -1 } : {};
    update({ ...now, search: { ...next, ...place } });
  };

  const search = (now: State): void => {
    if (now.search) return;
    play('open');
    update({ ...now, search: openSearch(now.library) });
  };

  /** Presses the focused key, or opens the best result after typing on a real keyboard. */
  const pressKey = (now: State, { query, key, results }: Search): void => {
    if (key >= 0) return type(now, press(query, KEYS[key]));
    if (results[0]) update({ ...now, search: { ...now.search!, onResults: true, index: 0 } });
  };

  const openMenu = (): void => {
    setTop('player');
    setMenu({ open: true, index: 0 });
  };

  const back = (now: State): void => {
    if (now.search) {
      play('back');
      return update({ ...now, search: null });
    }
    if (!now.page) return;
    play('back');
    setClosing(now.page);
    setTimeout(() => setClosing(null), PAGE_EXIT);
    update({ ...now, page: null });
  };

  /** Makes the zoom to the games go into the picture under the focus. */
  const aimWho = (): void => {
    const face = document
      .querySelector('#who .content:not(.leaving) .focused .face')
      ?.getBoundingClientRect();
    const origin = face && `${face.left + face.width / 2}px ${face.top + face.height / 2}px`;
    document
      .querySelector<HTMLElement>('#who .content:not(.leaving)')
      ?.style.setProperty('--origin', origin ?? 'center');
  };

  const closeWho = (): void => {
    aimWho();
    setWho((now) => ({ ...now, open: false }));
  };

  const askWho = (): void => {
    const index = players?.findIndex(({ id }) => id === player?.id) ?? 0;
    setWho({ open: true, now: firstView(players ?? [], index) });
  };

  /** Shows the games of a player, unless they are the ones on the screen. */
  const choose = async (find: () => Player | Promise<Player>, isNew = false): Promise<void> => {
    if (choosing.current) return;
    choosing.current = true;
    play('welcome');
    setWho((now) => ({ ...now, chosen: true }));
    try {
      const seen = new Promise((resolve) => setTimeout(resolve, CHOSEN));
      await painted();
      const next = await find();
      if (loaded.current !== next.id) {
        const plays = await api.choosePlayer(next.id);
        loaded.current = next.id;
        const { library } = current.current!;
        const games = library.games.map((game) => ({
          ...game,
          lastPlayed: plays[game.path] ?? null,
        }));
        update(withLibrary(null, { ...library, games }));
      }
      setPlayer(next);
      setTop(null);
      await Promise.all([painted(), seen]);
      const isOnline = network ? network.internet : navigator.onLine;
      if (isNew && synced && isOnline) {
        aimWho();
        offering.current = true;
        setSync({ open: true, now: OFFER });
      } else closeWho();
    } catch (error) {
      setWho(({ now }) => ({ now, open: true }));
      setNotice({ text: (error as Error).message, sticky: false });
    } finally {
      choosing.current = false;
    }
  };

  /** What the buttons do while it is asked who is playing. */
  const stepOnWho = async (action: Action, repeated: boolean): Promise<void> => {
    if (!players || choosing.current) return;
    if (off.focused && action !== 'home') return stepOnOff(action);
    if (who.now.view === 'people' && action === 'up') {
      if (repeated) return;
      tick('row');
      return setOff({ ...OFF_CLOSED, focused: 'off' });
    }
    setOff(OFF_CLOSED);
    const next = actOnWho(
      who.now,
      action,
      players,
      avatars.map(({ id }) => id),
    );
    if (next === who.now) return;
    if ('choose' in next) {
      const { choose: chosen } = next;
      return choose(() => chosen);
    }
    if ('leave' in next) {
      if (!player) return;
      play('back');
      return closeWho();
    }
    if ('create' in next) {
      const { name, avatar } = next.create;
      return choose(async () => {
        const added = await api.addPlayer(name, avatar);
        setPlayers([...players, added]);
        return added;
      }, true);
    }
    if ('save' in next) {
      const { save } = next;
      await api.savePlayer(save);
      setPlayers(players.map((one) => (one.id === save.id ? save : one)));
      if (player?.id === save.id) setPlayer(save);
      play('open');
      return setWho({ open: true, now: editView(save, who.now.view === 'name' ? 1 : 0) });
    }
    if ('remove' in next) {
      const { remove: removed } = next;
      const left = players.filter((one) => one.id !== removed.id);
      choosing.current = true;
      play('delete');
      setWho({ open: true, now: { view: 'deleting', player: removed } });
      try {
        await Promise.all([
          api.removePlayer(removed.id),
          new Promise((resolve) => setTimeout(resolve, DELETING)),
        ]);
        if (loaded.current === removed.id) loaded.current = null;
        if (player?.id === removed.id) setPlayer(null);
        setPlayers(left);
        setWho({ open: true, now: firstView(left) });
      } catch (error) {
        setWho(who);
        setNotice({ text: (error as Error).message, sticky: false });
      } finally {
        choosing.current = false;
      }
      return;
    }
    const typed = who.now.view === 'name' && next.view === 'name' && next.name !== who.now.name;
    if (next.view !== who.now.view) play(action === 'back' ? 'back' : 'open');
    else if (typed) play(action === 'delete' ? 'delete' : 'type');
    else tick(action === 'up' || action === 'down' ? 'row' : 'move', repeated);
    setWho({ open: true, now: next });
  };

  /** Changes to the new version, goes dark and opens again. */
  const installUpdate = async (text: string): Promise<void> => {
    const now = { text, note: 'Don’t turn off the console.', final: true };
    setWaiting({ ...now, open: true, light: 'on' });
    const seen = new Promise((resolve) => setTimeout(resolve, GOODBYE));
    const [error] = await Promise.all([api.installUpdate(), seen]);
    if (error) {
      setWaiting({ ...now, open: false, light: 'on' });
      return setNotice({ text: error, sticky: false });
    }
    setWaiting({ ...now, open: true, light: 'off' });
    await new Promise((resolve) => setTimeout(resolve, DARKENS));
    await api.finishUpdate();
  };

  /** Asks for the code that connects to Google Drive, and shows it. */
  const connect = async (): Promise<void> => {
    const time = ++asked.current;
    setSync({ open: true, now: { view: 'starting' } });
    const code = await api.connectSync();
    const now: SyncView =
      typeof code === 'string'
        ? { view: 'failed', problem: code, index: 0 }
        : { view: 'code', ...code };
    if (time === asked.current) setSync((before) => (before.open ? { ...before, now } : before));
  };

  const openSync = async (): Promise<void> => {
    if (!synced?.connected) return connect();
    place.current = 0;
    setSync({ open: true, now: gamesView(await api.syncedGames()) });
  };

  /** Does something with the cloud save of a game, and goes back to the list. */
  const changeSave = async (game: SyncedGame, change: Api['syncGame']): Promise<void> => {
    setSync({ open: true, now: { view: 'syncing', game } });
    const seen = new Promise((resolve) => setTimeout(resolve, SYNCING));
    const problem = change(game.id).catch((error: Error) => error.message);
    const [text] = await Promise.all([problem, seen]);
    if (text) setNotice({ text, sticky: false });
    const games = await api.syncedGames();
    const now = gamesView(games, place.current);
    setSync((before) => (before.open ? { ...before, now } : before));
  };

  /** Leaves the screen of the saves, to the games if they were not on the screen yet. */
  const leaveSync = (): void => {
    offering.current = false;
    asked.current++;
    api.cancelSync();
    setSync((now) => ({ ...now, open: false }));
    setWho((now) => ({ ...now, open: false }));
  };

  /** What the buttons do while the screen of the saves is open. */
  const stepOnSync = async (action: Action, repeated: boolean): Promise<void> => {
    const { now } = sync;
    const next = actOnSync(now, action);
    if (next === now) return;
    if ('view' in next) {
      if (next.view === now.view) tick('move', repeated);
      else play(action === 'back' ? 'back' : 'open');
      if (next.view === 'games') place.current = next.index;
      return setSync({ open: true, now: next });
    }
    play(action === 'back' ? 'back' : 'open');
    if ('connect' in next) return connect();
    if ('sync' in next) return changeSave(next.sync, api.syncGame);
    if ('remove' in next) return changeSave(next.remove, api.deleteCloudSave);
    if ('disconnect' in next) {
      setSync({ open: false, now });
      await api.disconnectSync();
      const text = 'Cloud saves are off. Your saves stay here and in Google Drive.';
      return setNotice({ text, sticky: false });
    }
    leaveSync();
  };

  /** Does what was chosen in a menu, once it has closed. */
  const leave = async ({ action, doing }: MenuItem): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, MENU_CLOSES));
    if (action === 'players') return askWho();
    if (action === 'edit') return setWho({ open: true, now: editView(player!) });
    if (action === 'sync') return openSync();
    if (action === 'quit') return api.quit();
    if (action === 'update') return installUpdate(doing);
    setWaiting({ open: true, text: doing, final: true });
    await new Promise((resolve) => setTimeout(resolve, GOODBYE));
    const error = await api.power(action);
    if (!error) return;
    setWaiting({ open: false, text: doing, final: true });
    setNotice({ text: `That could not be done. ${error}`, sticky: false });
  };

  const [darkness, touch] = useRest(splash === 'done' && !playing && !waiting.open, (error) =>
    setNotice({ text: `It could not go to sleep. ${error}`, sticky: false }),
  );

  const items = state ? menuOf(state.library.canTurnOff, canUpdate, synced !== null) : [];

  const openWifi = (): void => {
    play('open');
    setWifi({ open: true, now: listView() });
  };

  /** What the buttons do with the focus over the players. */
  const stepOnOff = async (action: Action): Promise<void> => {
    const choices = offMenuOf(state?.library.canTurnOff ?? false);
    const beside = !off.open && { left: 'wifi' as const, right: 'off' as const }[action as string];
    if (beside) {
      if (beside === off.focused || !network?.hasWifi) return;
      tick('move');
      return setOff({ ...OFF_CLOSED, focused: beside });
    }
    if (action === 'open' && off.focused === 'wifi') return openWifi();
    if (action === 'open') {
      play('open');
      if (!off.open) return setOff({ ...off, open: true });
      setOff({ ...off, open: false });
      return leave(choices[off.index]);
    }
    if (action === 'back' || (action === 'down' && !off.open)) {
      if (action === 'back') play('back');
      else tick('row');
      return setOff(off.open ? { ...OFF_CLOSED, focused: 'off' } : OFF_CLOSED);
    }
    if (!off.open || (action !== 'up' && action !== 'down')) return;
    const index = moveChoice(off.index, action, choices.length);
    if (index === off.index) return;
    tick('move');
    setOff({ ...off, index });
  };

  const lookForWifis = useCallback(async (): Promise<Wifi[]> => {
    const list = await api.wifis().catch(() => []);
    setWifi((before) => {
      const { now } = before;
      if (now.view !== 'list') return before;
      const name = shownWifis.current?.[now.index]?.name;
      return { ...before, now: name ? listOn(name, list, now.problem) : now };
    });
    shownWifis.current = list;
    setWifis(list);
    return list;
  }, []);

  const isFirst = players?.length === 0;
  if (isFirst && network?.by === 'cable' && wifi.open && wifi.now.view !== 'joining') {
    setWifi({ ...wifi, open: false });
  }

  const listing = wifi.open && ['ask', 'list'].includes(wifi.now.view);
  useEffect(() => {
    if (!listing) return;
    void lookForWifis();
    const timer = setInterval(() => void lookForWifis(), WIFI_TIME);
    return () => clearInterval(timer);
  }, [listing, lookForWifis]);

  /** Connects to a Wi-Fi network, and asks for its password again when it is not right. */
  const join = async (name: string, password: string | null): Promise<void> => {
    setWifi({ open: true, now: { view: 'joining', name } });
    const locked = wifis?.find((one) => one.name === name)?.locked;
    const problem = await api
      .joinWifi(name, password)
      .catch((error: Error) => `It could not connect. ${error.message}`);
    void lookAtNetwork();
    if (problem) {
      play('back');
      const again = locked && /password/.test(problem);
      const now = again
        ? passwordView(name, password ?? '', problem)
        : listOn(name, wifis ?? [], problem);
      return setWifi((before) => ({ ...before, now }));
    }
    play('open');
    setWifi((before) => ({ ...before, open: false }));
  };

  /** What the buttons do while choosing the Wi-Fi. */
  const stepOnWifi = async (action: Action, repeated: boolean): Promise<void> => {
    const { now } = wifi;
    const next = actOnWifi(now, action, wifis ?? [], isFirst);
    if (next === now) return;
    if ('leave' in next) {
      play(action === 'back' ? 'back' : 'open');
      return setWifi({ open: false, now });
    }
    if ('join' in next) {
      play('open');
      return join(next.join, next.password);
    }
    if ('forget' in next) {
      play('delete');
      await api.forgetWifi(next.forget).catch((error: Error) => console.error(error));
      void lookAtNetwork();
      return setWifi({ open: true, now: listOn(next.forget, await lookForWifis()) });
    }
    if (next.view !== now.view) play(action === 'back' ? 'back' : 'open');
    else if (action === 'open') play('type');
    else if (action === 'delete') play('delete');
    else tick(action === 'up' || action === 'down' ? 'row' : 'move', repeated);
    setWifi({ open: true, now: next });
  };

  /** What the buttons do while the menu of the player is open. */
  const answer = async (index: number, action: Action): Promise<void> => {
    if (action === 'back') {
      play('back');
      return setMenu({ open: false, index });
    }
    if (action === 'open') {
      play('open');
      setMenu({ open: false, index });
      return leave(items[index]);
    }
    if (action !== 'up' && action !== 'down') return;
    const next = moveChoice(index, action, items.length);
    if (next === index) return;
    tick('move');
    setMenu({ open: true, index: next });
  };

  if (volume === null && top === 'headphones') setTop('player');

  /** What the buttons do with the focus above the games. Whether they did something. */
  const stepOnTop = (now: State, action: Action): boolean => {
    if (action === 'open') {
      if (top === 'search') search(now);
      else if (top === 'wifi') openWifi();
      else if (top === 'headphones') {
        play('open');
        setTuning(true);
      } else {
        play('open');
        openMenu();
      }
      return true;
    }
    if (action === 'up' || action.startsWith('page')) return true;
    if (!['left', 'right', 'down', 'back'].includes(action)) return false;
    const icons = [
      'search',
      ...(volume === null ? [] : ['headphones']),
      ...(network?.hasWifi ? ['wifi'] : []),
      'player',
    ];
    const sideways = action === 'left' || action === 'right';
    const next = sideways ? icons[moveChoice(icons.indexOf(top!), action, icons.length)] : null;
    if (next === top) return true;
    if (action === 'back') play('back');
    else tick(next ? 'move' : 'row');
    setTop(next as typeof top);
    return true;
  };

  const naming = wifi.open ? wifi.now.view === 'password' : who.open && who.now.view === 'name';
  const typing =
    naming || Boolean(state?.search && !state.search.onResults && !who.open && !wifi.open);

  /** Until when pressing Open does nothing, so that a double press doesn't open what comes next. */
  const quiet = useRef(0);
  const screen = [
    who.open && who.now.view,
    wifi.open && wifi.now.view,
    sync.open && sync.now.view,
    menu.open,
    tuning,
    off.open,
    state?.page?.system.id,
    Boolean(state?.search),
    playing,
    splash,
  ].join();
  useLayoutEffect(() => {
    quiet.current = performance.now() + SETTLE;
  }, [screen]);

  const onStep = ({ action, repeated, double }: Step): void => {
    const now = current.current;
    if (!now) return;
    if (waiting.open || touch()) return;
    if (action === 'open') {
      const time = performance.now();
      if (typing && time < quiet.current - SETTLE + SETTLE_KEYS) return;
      if ((!typing && time < quiet.current) || choosing.current) {
        quiet.current = time + SETTLE;
        return;
      }
    }
    if (double && !typing) return;
    if (wifi.open && action !== 'home') return void stepOnWifi(action, repeated);
    if (wifi.open && who.open) {
      if (isFirst || wifi.now.view === 'joining') return;
      play('back');
      return setWifi((now) => ({ ...now, open: false }));
    }
    if (sync.open && action !== 'home') return void stepOnSync(action, repeated);
    if (sync.open && who.open) return leaveSync();
    if (who.open) return void stepOnWho(action, repeated);
    if (action === 'home') {
      if (wifi.open && wifi.now.view === 'joining') return;
      play('open');
      setMenu((now) => ({ ...now, open: false }));
      setTuning(false);
      setSync((now) => ({ ...now, open: false }));
      setWifi((now) => ({ ...now, open: false }));
      return askWho();
    }
    if (menu.open) return void answer(menu.index, action);
    if (tuning) return tune(action, repeated);
    if (top && !now.search && stepOnTop(now, action)) return;
    if (action === 'rescan') return void rescan();
    if (action === 'mute') {
      return setNotice({ text: toggleMute() ? 'Sound off' : 'Sound on', sticky: false });
    }
    if (action === 'search') {
      if (now.search || top === 'search') return;
      tick(top ? 'move' : 'row');
      return setTop('search');
    }
    if (action === 'delete') return type(now, now.search?.query.slice(0, -1) ?? '');
    if (action === 'open') {
      return now.search && !now.search.onResults ? pressKey(now, now.search) : open(now);
    }
    if (action === 'back') return back(now);
    const next = moved(now, action);
    if (next === now) {
      if (action !== 'up' || repeated || now.search) return;
      tick('row');
      return setTop('player');
    }
    tick(action === 'up' || action === 'down' ? 'row' : 'move', repeated);
    update(next);
  };
  const onType = (character: string): void => {
    const now = current.current;
    if (touch()) return;
    if (wifi.open) {
      if (wifi.now.view !== 'password') return;
      play('type');
      const password = wifi.now.password + character;
      return setWifi({ open: true, now: withPassword(wifi.now, password, -1) });
    }
    if (who.open) {
      if (who.now.view !== 'name') return;
      play('type');
      return setWho({ open: true, now: withName(who.now, who.now.name + character, -1) });
    }
    if (now?.search) type(now, now.search.query + character.toLowerCase(), true);
  };
  useInput(
    onStep,
    playing || splash === 'on' || asking,
    naming || (state?.search && !who.open && !wifi.open) ? onType : null,
  );

  const shown = state?.page ?? closing;
  const tint = colorOf(who, players ?? [], player, avatars);
  return (
    <>
      {splash !== 'done' && (
        <Splash
          ready={resting !== null && players !== null}
          tint={tint}
          onLeave={leaveSplash}
          onDone={endSplash}
        />
      )}
      {resting && <Backdrop item={browsedItem(resting)} />}
      <div id="stage" className={who.open ? 'away' : undefined}>
        {state && <EmptyScreen library={state.library} tint={tint} />}
        {resting && <Banner item={browsedItem(resting)} />}
        {shown && (
          <div className={state?.page ? 'emblem' : 'emblem leaving'}>
            <ConsoleLogo system={shown.system} />
          </div>
        )}
        <main ref={main} className={top ? 'resting' : undefined} hidden={state?.rows.length === 0}>
          {state && (
            <Home
              rows={state.rows}
              focus={state.focus}
              viewport={viewport}
              behind={state.page !== null || state.search !== null}
            />
          )}
          {shown && (
            <ConsolePage
              key={shown.system.id}
              system={shown.system}
              games={shown.games}
              index={shown.index}
              viewport={viewport}
              leaving={!state?.page}
              behind={Boolean(state?.search)}
            />
          )}
        </main>
        <div id="veil" className={top && !state?.search ? 'on' : undefined} />
        <Fade id={state?.search ? 'search' : null} value={state?.search ?? null}>
          {(search, leaving) => (
            <SearchScreen
              search={search!}
              library={state!.library}
              viewport={viewport}
              leaving={leaving}
            />
          )}
        </Fade>
      </div>
      {state && (
        <div
          id="top"
          className={state.search ? 'covered' : who.open ? 'away' : menu.open ? 'open' : undefined}
        >
          <div className={top === 'search' ? 'lens focused' : 'lens'}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m15.5 15.5 5 5" />
            </svg>
            <p>Search</p>
          </div>
          <Fade id={volume === null ? null : 'headphones'} value={volume}>
            {(now, leaving) => (
              <Headphones
                volume={now!}
                focused={top === 'headphones'}
                open={tuning}
                leaving={leaving}
              />
            )}
          </Fade>
          {network && <NetworkIcon network={network} focused={top === 'wifi'} />}
          {player && (
            <div className="account">
              <div className={top === 'player' ? 'player focused' : 'player'}>
                <Face avatar={avatars.find(({ id }) => id === player.avatar)} name={player.name} />
                {canUpdate && <i className="new" />}
                <p>{player.name}</p>
              </div>
              <PlayerMenu {...menu} name={player.name} items={items} updating={updating} />
            </div>
          )}
          <Clock />
        </div>
      )}
      <SyncScreen {...sync} syncing={synced?.syncing ?? false} tint={tint} />
      <WifiScreen {...wifi} list={wifis} tint={tint} />
      {players && (
        <WhoScreen
          who={who.now}
          open={who.open}
          covered={covered || wifi.open}
          chosen={Boolean(who.chosen)}
          players={players}
          avatars={avatars}
          clouds={clouds}
          tint={tint}
          above={off.focused !== null}
        >
          <div id="corner" className={off.open ? 'open' : undefined}>
            {network && <NetworkIcon network={network} focused={off.focused === 'wifi'} />}
            <Fade id={who.now.view === 'people' && state ? 'off' : null} value={off}>
              {(now, leaving) => (
                <OffButton
                  now={now}
                  canTurnOff={state!.library.canTurnOff}
                  updating={updating}
                  leaving={leaving}
                />
              )}
            </Fade>
            <Clock />
          </div>
        </WhoScreen>
      )}
      <Notices
        installed={installed}
        text={notice.text}
        download={waiting.open ? null : download}
        updating={updating}
      />
      <GamepadScreen asking={asking} tint={tint} />
      <Waking waking={waking} />
      <div ref={covers} />
      <div id="dim" className={darkness} />
      <Waiting
        {...waiting}
        progress={waiting.final ? null : (download?.percent ?? null)}
        tint={tint}
      />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
