import { app, BaseWindow, ipcMain, powerMonitor, webContents, WebContentsView } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import {
  score,
  type Details,
  type Library,
  type Player,
  type PowerAction,
  type Rest,
  type GamepadState,
} from '../shared.ts';
import { Art } from './art.ts';
import { Avatars } from './avatars.ts';
import { missingBios, shareBios } from './bios.ts';
import { withBackground } from './backgrounds.ts';
import { Catalogue } from './catalogue.ts';
import GOOGLE_APP from '../../resources/google.json' with { type: 'json' };
import { DemoSync } from './demo-sync.ts';
import { GOOGLE } from './drive.ts';
import { loadConfig, type Config } from './config.ts';
import type { GameOfSave } from './cloud.ts';
import { Clouds } from './clouds.ts';
import { gameOf, needsUnpacking, writePlaylist } from './discs.ts';
import { Downloads } from './downloads.ts';
import { Emulators } from './emulators.ts';
import { BIOS, DATA, RESOURCES, ROMS, ROOT } from './folders.ts';
import type { Entry } from './launchbox.ts';
import { Gamepads } from './gamepads.ts';
import { codeOf } from './images.ts';
import { resolveCommand, run } from './launch.ts';
import { followNetwork, forgetWifi, joinWifi, network, wifis } from './network.ts';
import { placePage } from './notch.ts';
import { freePorts, PauseMenu, type PlayedGame, type Ports } from './pause.ts';
import { addOptions } from './options.ts';
import { FIRST, folderOf, Players, savesOf } from './players.ts';
import { systemsOf } from './save-folders.ts';
import { scan, tellRegions } from './scan.ts';
import { Store, type Rom } from './store.ts';
import { SYSTEMS } from './systems.ts';
import { lookAtSystem, Updates, updateSystem } from './updates.ts';
import { Watcher } from './watcher.ts';

const DEMO = process.argv.includes('--demo');
const MAC = process.platform === 'darwin';
/** Set when RetroStation is all that the computer runs. */
const CONSOLE = process.argv.includes('--console');
/** Whether it opens again after an update, with the TV and its sound already on. */
const UPDATED = process.argv.includes('--updated');
const WINDOWED = process.argv.includes('--windowed');
const ICON = join(__dirname, 'assets/icon.png');
const DISCS = join(DATA, 'discs');
/** Where the emulators look for the BIOS and the other files they need. */
const SYSTEM_FILES = join(DATA, 'bios');
const CONFIG = join(DATA, 'config.json');
const PLATFORMS = SYSTEMS.map((s) => s.platform);

const gamepads = new Gamepads();
/** How many seconds without a gamepad pause the game. */
const LOST = 2;

let window: BaseWindow;
let page: WebContentsView;
let store: Store;
let art: Art;
let players: Players;
let ports: Ports;
/** Where the games of the current player are saved. */
let saved = DATA;
let config: Config;
let settings: string;
let pauseMenu: PauseMenu;
let emulators: Emulators;
let percent = -1;
let catalogues = new Map<string, Catalogue>();
let roms = new Map<string, Rom>();
let updating: Promise<void> | null = null;
let systemUpdating = false;
// Lets the .asar files of an old Electron be deleted like any other file.
process.noAsar = true;
const updates = new Updates(ROOT);
/** The cloud saves. Null when this copy of RetroStation has no app in Google. */
const clouds =
  GOOGLE_APP.id && !DEMO
    ? new Clouds({ ...GOOGLE, ...GOOGLE_APP }, DATA, {
        changed: (sync) => send('sync-changed', sync),
        lost: () => send('notice', 'Google Drive was disconnected.', false),
        gameOf: gameOfSave,
      })
    : null;
/** The commit of the newest version of RetroStation, when it is not the one in use. */
let newVersion: string | null = null;
/** Whether there are updates of the system, which need a restart. */
let newSystem = false;
/** Whether the updates of the system are being looked for. */
let looking = false;
let installing = false;
const avatars = new Avatars(join(DATA, 'avatars'));
const downloads = new Downloads(fetchArt);
const watcher = new Watcher(() => send('changed'));
let playing = false;

/** The codes of the games whose saves are named after them, by the path of the game. */
const codes = new Map<string, string | null>();
const CODED = ['gamecube', 'wii', 'psp'];

/** The game with a code. */
async function gameWithCode(code: string): Promise<Rom | null> {
  for (const rom of roms.values()) {
    if (!CODED.includes(rom.system)) continue;
    const path = rom.discs?.[0] ?? rom.path;
    if (!codes.has(path)) codes.set(path, await codeOf(path).catch(() => null));
    if (codes.get(path) === code) return rom;
  }
  return null;
}

/** The game of a save, by its emulator and the name of the file or the code that it has. */
async function gameOfSave(key: string): Promise<GameOfSave | null> {
  const name = key.slice(key.lastIndexOf('/') + 1);
  if (name === 'pcsx-card2') return { title: 'Second memory card', system: 'psx' };
  const systems = systemsOf(key);
  const named = [...roms.values()].find(
    ({ path, system }) => systems.includes(system) && gameOf(path) === name,
  );
  const found = named ?? (await gameWithCode(name));
  if (found || systems.length !== 1) return found;
  return { title: name, system: systems[0] };
}

/** The RetroArch core in a console's command. */
const coreOf = (command: string[]): string | undefined =>
  /\{core:([^}]+)\}/.exec(command.join(' '))?.[1];

type Channel =
  | 'details'
  | 'changed'
  | 'progress'
  | 'updating'
  | 'update'
  | 'notice'
  | 'avatars'
  | 'sync-changed'
  | 'network-changed';

function send(channel: Channel, ...args: unknown[]): void {
  if (!window.isDestroyed()) page.webContents.send(channel, ...args);
}

function loadCatalogues(): void {
  catalogues = new Map(
    SYSTEMS.map((s) => [s.id, new Catalogue(store.entries(s.platform).map(withBackground))]),
  );
}

/**
 * Tells RetroArch the console of each emulator. Without it, RetroArch closes when it is asked
 * whether a game is paused. Returns the settings for it to be read.
 */
async function describeCores(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const cores = SYSTEMS.flatMap(({ id, command }) => {
    const core = coreOf(command);
    return core ? [{ id, core }] : [];
  });
  for (const { id, core } of cores) {
    const lines = [`corename = "${core}"`, `systemid = "${id}"`, 'savestate = "true"'];
    await writeFile(join(dir, `${core}_libretro.info`), `${lines.join('\n')}\n`);
  }
  return [
    `libretro_directory = "${dirname(emulators.corePath(''))}"`,
    `libretro_info_path = "${dir}"`,
    'core_info_cache_enable = "false"',
    `joypad_autoconfig_dir = "${emulators.pads}"`,
  ];
}

/**
 * Prepares the RetroArch settings, returned as the list of files that --appendconfig takes.
 * Some differ because each system numbers the gamepad's buttons its own way. The core options
 * and the saved games live with the library, so they are kept.
 */
async function prepareSettings(dir: string): Promise<string> {
  const options = join(dir, 'core-options.cfg');
  await addOptions(join(RESOURCES, 'core-options.cfg'), options);
  const local = join(dir, 'retroarch.cfg');
  const saves = join(saved, 'saves');
  const states = join(saved, 'states');
  const own = join(dir, 'retroarch');
  const history = ['favorites', 'history', 'image_history', 'music_history', 'video_history'];
  await Promise.all(
    [saves, states, BIOS, SYSTEM_FILES, own].map((path) => mkdir(path, { recursive: true })),
  );
  const lines = [
    'global_core_options = "true"',
    `core_options_path = "${options}"`,
    `savefile_directory = "${saves}"`,
    `savestate_directory = "${states}"`,
    `system_directory = "${SYSTEM_FILES}"`,
    `playlist_directory = "${join(own, 'playlists')}"`,
    `log_dir = "${join(own, 'logs')}"`,
    `recording_output_directory = "${join(own, 'records')}"`,
    `recording_config_directory = "${join(own, 'records_config')}"`,
    'network_cmd_enable = "true"',
    `network_cmd_port = "${ports.commands}"`,
    `network_remote_base_port = "${ports.pad}"`,
    ...(MAC ? [] : await describeCores(join(own, 'info'))),
    ...history.map((name) => `content_${name}_path = "${join(own, `${name}.lpl`)}"`),
  ];
  await writeFile(local, `${lines.join('\n')}\n`);
  const names = ['retroarch.cfg', `${process.platform}.cfg`];
  if (process.platform === 'linux' && !CONSOLE) names.push('select.cfg');
  return [...names.map((name) => join(RESOURCES, name)), local].join('|');
}

/** The settings for the games of a console, with the ones only for its emulator on this system. */
function settingsFor(system: string): string {
  const own = join(RESOURCES, `${process.platform}-${coreOf(commandFor(system))}.cfg`);
  return existsSync(own) ? `${settings}|${own}` : settings;
}

/** Whether a list has something that was not in it when it was last saved. */
function hasNew(setting: string, list: string[]): boolean {
  const saved = JSON.parse(store.setting(setting) ?? '[]') as string[];
  return list.some((item) => !saved.includes(item));
}

/** Marks a database with the same pictures on every computer. */
const SHARED = 'same pictures';

/** Downloads the game database unless the one saved already covers every console. */
async function updateDatabase(): Promise<void> {
  const wanted = [...PLATFORMS, SHARED];
  if (!hasNew('platforms', wanted)) return;
  send('notice', 'Downloading the game database. This happens only once.', true);
  const entries = await new Promise<Entry[]>((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'database-worker.cjs'), { workerData: PLATFORMS });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  store.replaceEntries(entries);
  store.saveSetting('platforms', JSON.stringify(wanted));
  loadCatalogues();
  send('notice', '', false);
  send('changed');
}

/** The picture of a game, or the usual one when the one chosen by hand is not there. */
function artOf({ art: file, artHeight, usualArt }: Entry): Pick<Details, 'art' | 'artHeight'> {
  const chosen = art.url(file, 'art');
  return chosen ? { art: chosen, artHeight } : { art: art.url(usualArt ?? null, 'art') };
}

function toDetails(entry: Entry): Details {
  const { summary, developer, year, genres, rating, votes } = entry;
  const publisher = entry.publisher || developer;
  return {
    ...{ summary, publisher, year, genres, rating, votes },
    ...artOf(entry),
    logo: art.url(entry.logo, 'logo') ?? art.url(entry.usualLogo ?? null, 'logo'),
  };
}

const entryFor = (rom: Rom): Entry | null => catalogues.get(rom.system)?.find(rom.title) ?? null;

/** Whether some picture of a game is still to be downloaded. */
const isMissingArt = (entry: Entry): boolean =>
  art.isMissing(entry.art, 'art') ||
  art.isMissing(entry.logo, 'logo') ||
  (!art.url(entry.art, 'art') && art.isMissing(entry.usualArt ?? null, 'art')) ||
  (!art.url(entry.logo, 'logo') && art.isMissing(entry.usualLogo ?? null, 'logo'));

/** Downloads the pictures of a game that are missing, and tells the window. */
async function fetchArt(path: string): Promise<void> {
  const rom = roms.get(path);
  const entry = rom && entryFor(rom);
  if (!entry || !isMissingArt(entry)) return;
  await Promise.all([art.fetch(entry.art, 'art'), art.fetch(entry.logo, 'logo')]);
  if (!art.url(entry.art, 'art')) await art.fetch(entry.usualArt ?? null, 'art');
  if (!art.url(entry.logo, 'logo')) await art.fetch(entry.usualLogo ?? null, 'logo');
  send('details', path, toDetails(entry));
}

/** Gets the pictures of every game little by little, the best games first. */
function fetchAllArt(): void {
  const scores = new Map([...roms.values()].map((rom) => [rom.path, score(entryFor(rom))]));
  downloads.setOthers([...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!));
}

/** Every game in the database that has pictures, with no files behind them. */
function demoGames(): Rom[] {
  return SYSTEMS.flatMap((system) =>
    store
      .entries(system.platform)
      .filter(({ art, logo, title }) => {
        const isMain = catalogues.get(system.id)?.find(title)?.title === title;
        return art && logo && isMain;
      })
      .map(({ title }) => ({
        ...{ path: `demo:${system.id}/${title}`, size: 0, mtime: 0 },
        ...{ system: system.id, title, region: '', lastPlayed: null },
      })),
  );
}

ipcMain.handle('players', () => players.list());

ipcMain.handle('avatars', () => {
  avatars.fetchAll(() => send('avatars'));
  return avatars.list();
});

ipcMain.handle('add-player', (_, name: string, avatar: string) => players.add(name, avatar));

/** Uses the saved games of a player from now on. */
async function usePlayer(id: string): Promise<void> {
  store.player = id;
  saved = folderOf(DATA, id);
  settings = await prepareSettings(DATA);
}

ipcMain.handle('save-player', (_, player: Player) => players.save(player));

ipcMain.handle('remove-player', async (_, id: string): Promise<void> => {
  players.remove(id);
  await clouds?.forget(id);
  const folders = savesOf(DATA, id);
  await Promise.all(folders.map((path) => rm(path, { recursive: true, force: true })));
  if (store.player === id) await usePlayer(FIRST);
});

ipcMain.handle('choose-player', async (_, id: string): Promise<Record<string, number>> => {
  if (!players.list().some((player) => player.id === id)) throw new Error('No such player.');
  await usePlayer(id);
  demoSync?.use(id);
  clouds?.use(id);
  return store.plays([...roms.values()]);
});

ipcMain.on('quit', () => app.quit());

ipcMain.on('want-art', (_, paths: string[]) => downloads.setUrgent(paths));

ipcMain.handle('scan', async (): Promise<Library> => {
  config = loadConfig(CONFIG);
  const dirs = [ROMS, ...config.romsDirs];
  if (!DEMO) await watcher.follow(dirs);
  const list = DEMO ? demoGames() : await scan(dirs, store);
  roms = new Map(list.map((rom) => [rom.path, rom]));
  updating ??= updateDatabase()
    .catch((error: Error) => {
      console.error(error);
      send('notice', `Art and descriptions could not be downloaded. ${error.message}`, false);
    })
    .finally(() => (updating = null));
  for (const id of DEMO ? [] : new Set(list.map((rom) => rom.system))) {
    prepare(id).catch((error: Error) => console.error(error));
  }
  if (!DEMO) fetchAllArt();
  return {
    romsDir: ROMS,
    canTurnOff: CONSOLE,
    systems: SYSTEMS.map(({ id, name, logo }) => ({ id, name, logo })),
    games: tellRegions(list).map((rom) => {
      const { path, system, title, region, lastPlayed } = rom;
      const entry = entryFor(rom);
      const otherNames = entry ? [entry.title, ...entry.otherNames] : [];
      const details = entry && toDetails(entry);
      return { path, system, title, otherNames, region, lastPlayed, details };
    }),
  };
});

/** Brings the window back after a game, insisting until it has kept the focus for a moment. */
async function takeFocus(): Promise<void> {
  for (let tries = 0, kept = 0; tries < 20 && kept < 5; tries++) {
    if (window.isDestroyed() || playing) return;
    if (window.isFocused()) kept++;
    else {
      kept = 0;
      app.focus({ steal: true });
      window.focus();
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

const commandFor = (id: string): string[] =>
  config.commands[id] ?? SYSTEMS.find((system) => system.id === id)!.command;

const prepare = (id: string): Promise<void> =>
  emulators.prepare(commandFor(id), SYSTEMS.find((system) => system.id === id)!.name);

/** Gets the discs of a game ready, and returns the file to open. */
async function openDiscs(discs: string[]): Promise<string> {
  const unpacking = needsUnpacking(discs, DISCS);
  if (unpacking) send('notice', 'Unpacking the game. This happens only once.', true);
  try {
    return await writePlaylist(discs, DISCS);
  } finally {
    if (unpacking) send('notice', '', false);
  }
}

/** What the pause menu needs to know about the game that is opening. */
function playedGame(rom: Rom, file: string): PlayedGame {
  const entry = entryFor(rom);
  const system = SYSTEMS.find(({ id }) => id === rom.system);
  const core = system?.emulator ?? coreOf(commandFor(rom.system)) ?? '';
  return {
    title: rom.title,
    logo: entry && art.url(entry.logo, 'logo'),
    discs: rom.discs?.length ?? 1,
    states: { dir: join(saved, 'states'), core, name: basename(file, extname(file)) },
  };
}

function showProgress(what: string, done: number): void {
  const now = Math.floor(done * 100);
  if (now === percent) return;
  percent = now;
  send('progress', what, now);
}

/** Whether Ubuntu is updating itself. */
async function isSystemUpdating(): Promise<boolean> {
  const command = ['show', '--property=ActiveState', '--value', 'apt-daily-upgrade.service'];
  const { stdout } = await promisify(execFile)('systemctl', command);
  return stdout.trim() === 'activating';
}

/** Tells the window each time the system starts or finishes updating itself. */
async function followSystem(): Promise<void> {
  for (; !window.isDestroyed(); await sleep(5000)) {
    const now = await isSystemUpdating().catch(() => false);
    if (now !== systemUpdating) send('updating', now);
    systemUpdating = now;
  }
}

/** How often to look for updates of RetroStation and of the system, in milliseconds. */
const LOOK = 5 * 60_000;
const LOOK_AT_SYSTEM = 60 * 60_000;
/** How soon to look again after an error, like when the network is not back yet. */
const LOOK_AGAIN = 60_000;

/** When the system was looked at. */
let systemSeen = 0;
/** Looks for updates now, without waiting for the next time. */
let lookNow = (): void => {};

/** Looks for updates of RetroStation, and of the system when it is time. */
async function lookForUpdates(): Promise<void> {
  newVersion = await updates.look();
  if (Date.now() - systemSeen < LOOK_AT_SYSTEM) return;
  looking = true;
  try {
    newSystem = await lookAtSystem();
    systemSeen = Date.now();
  } finally {
    looking = false;
  }
}

/** Tells the window when there are updates. Never looks for them during a game. */
async function followUpdates(): Promise<void> {
  while (!window.isDestroyed()) {
    let next = LOOK;
    if (!playing && !installing) {
      await lookForUpdates().catch((error: Error) => {
        console.error(error.message);
        next = LOOK_AGAIN;
      });
      if (newVersion || newSystem) send('update');
    }
    await Promise.race([sleep(next), new Promise<void>((resolve) => (lookNow = resolve))]);
  }
}

/** Installs what there is to update. Returns what went wrong, if anything. */
async function installUpdates(): Promise<string | null> {
  try {
    if (newVersion) await updates.change(newVersion);
  } catch (error) {
    console.error(error);
    return 'RetroStation could not be updated, so it stays as it was.';
  }
  newVersion = null;
  try {
    if (newSystem) await updateSystem();
  } catch (error) {
    console.error(error);
    return 'The system could not be updated. It will try again later.';
  }
  return null;
}

ipcMain.handle('install-update', async (): Promise<string | null> => {
  if (DEMO) {
    await sleep(6000);
    app.relaunch();
    return null;
  }
  if (playing || installing || !(newVersion || newSystem)) return 'There is nothing to update now.';
  installing = true;
  try {
    return await installUpdates();
  } finally {
    installing = false;
  }
});

/** What tells console-session.sh to open RetroStation again. */
const AGAIN = 75;

/** Opens the new version, or restarts the computer when the system changed. */
ipcMain.handle('finish-update', async (): Promise<void> => {
  if (newSystem) await promisify(execFile)('systemctl', ['reboot']).catch(console.error);
  else if (CONSOLE) app.exit(AGAIN);
  else app.quit();
});

/** Gets what a game needs to run. Returns what went wrong, if anything. */
ipcMain.handle('prepare', async (_, path: string): Promise<string | null> => {
  const rom = roms.get(path);
  if (!rom || DEMO) return null;
  try {
    await shareBios(BIOS, SYSTEM_FILES);
    const missing = await missingBios(rom.system, SYSTEM_FILES, rom.discs?.[0] ?? path);
    if (missing) {
      const { name } = SYSTEMS.find(({ id }) => id === rom.system)!;
      return `This game needs the ${missing} of the ${name}. Copy it to the BIOS folder.`;
    }
    await prepare(rom.system);
    if (rom.discs) await openDiscs(rom.discs);
    return null;
  } catch (error) {
    console.error(error);
    return (error as Error).message;
  }
});

/** Waits until console-screen.sh has sent the sound to the TV. */
ipcMain.handle('sound-ready', async (): Promise<void> => {
  const mark = join(process.env.XDG_RUNTIME_DIR ?? '/tmp', 'retrostation-sound');
  for (let i = 0; CONSOLE && i < 120 && !existsSync(mark); i++) await sleep(50);
});

/** How long the intro has to itself, in milliseconds. */
const INTRO = 8000;

/** Keeps the version that has opened, and starts looking for others after the intro. */
async function settle(): Promise<void> {
  await updates.accept();
  await sleep(INTRO);
  await updates.clean().catch(console.error);
  await followUpdates();
}

/** Tells the spinner of scripts/startup that RetroStation is ready. */
ipcMain.once('intro', () => {
  if (CONSOLE) writeFile('/run/retrostation/done', '').catch(() => {});
  if (CONSOLE) void settle().catch(console.error);
});

const POWER: Record<PowerAction, string> = { sleep: 'suspend', off: 'poweroff', restart: 'reboot' };

ipcMain.handle('power', async (_, action: PowerAction): Promise<string | null> => {
  if (!CONSOLE) return 'This computer is not turned off from here.';
  try {
    await promisify(execFile)('systemctl', [POWER[action]]);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
});

ipcMain.handle('network', () => (CONSOLE ? network().catch(() => null) : null));

ipcMain.handle('wifis', () => (CONSOLE ? wifis() : []));

ipcMain.handle('join-wifi', (_, name: string, password: string | null) =>
  CONSOLE ? joinWifi(name, password) : 'The Wi-Fi is not managed from here.',
);

ipcMain.handle('forget-wifi', async (_, name: string): Promise<void> => {
  if (CONSOLE) await forgetWifi(name);
});

ipcMain.handle('tick', (_, duration: number) => gamepads.tick(duration));
ipcMain.handle('gamepad', async (): Promise<GamepadState> => {
  if (!CONSOLE) return { connected: null, silent: false, known: true, pairing: null };
  const now = await gamepads.state();
  if (now.connected) gamepads.rest();
  else gamepads.look();
  return now;
});

/** Pauses the game when the gamepad is lost. Returns how to stop. */
function watchGamepad(): () => void {
  let seen = false;
  let before = true;
  let times = 0;
  const timer = setInterval(async () => {
    const connected = await gamepads.any();
    if (connected && !before) await emulators.knowPads();
    before = connected;
    seen ||= connected;
    times = connected || !seen ? 0 : times + 1;
    if (times < LOST) return;
    pauseMenu.pause();
    seen = false;
  }, 1000);
  return () => clearInterval(timer);
}

ipcMain.handle('rest', (): Rest => {
  const { dimAfter, sleepAfter } = loadConfig(CONFIG);
  const time = (minutes: number): number =>
    CONSOLE && minutes > 0 ? minutes * 60_000 : Number.POSITIVE_INFINITY;
  return { dim: time(dimAfter), sleep: time(sleepAfter) };
});

/** Without games it stays awake, so that the folder for them can be reached. */
ipcMain.handle(
  'can-sleep',
  () =>
    roms.size > 0 &&
    !systemUpdating &&
    !updating &&
    !looking &&
    !installing &&
    !clouds?.syncing &&
    !emulators.busy &&
    !watcher.busy,
);

const demoSync = DEMO ? new DemoSync((sync) => send('sync-changed', sync)) : null;
ipcMain.handle('sync', () => demoSync?.state() ?? clouds?.state() ?? null);
ipcMain.handle('connect-sync', () => (demoSync ?? clouds)?.connect());
ipcMain.on('cancel-sync', () => (demoSync ?? clouds)?.cancel());
ipcMain.handle('disconnect-sync', () => (demoSync ?? clouds)?.disconnect());
ipcMain.handle('synced-games', () => demoSync?.games([...roms.values()]) ?? clouds?.games() ?? []);
ipcMain.handle('synced-players', () => (demoSync ?? clouds)?.players() ?? []);
ipcMain.handle('sync-game', (_, id: string) => (demoSync ?? clouds)?.syncGame(id) ?? null);
ipcMain.handle('delete-cloud-save', (_, id: string) => (demoSync ?? clouds)?.delete(id) ?? null);

ipcMain.handle('launch', async (_, path: string) => {
  const rom = roms.get(path);
  if (!rom || playing) {
    return { error: rom ? null : 'That game is no longer there.', lastPlayed: null };
  }
  if (DEMO) return { error: 'This is the demo, so there is no game to open.', lastPlayed: null };
  playing = true;
  watcher.pause();
  downloads.pause();
  await clouds?.beforeGame();
  const lastPlayed = Date.now();
  try {
    const retroarch = emulators.retroArch() ?? '';
    const tv = config.tvEffect ? `--set-shader=${join(RESOURCES, 'shaders/tv.slangp')}` : '';
    const file = rom.discs ? await openDiscs(rom.discs) : path;
    const values = { rom: file, retroarch, settings: settingsFor(rom.system), tv };
    await emulators.knowPads();
    const unfollow = pauseMenu.follow(playedGame(rom, file));
    const unwatch = CONSOLE ? watchGamepad() : () => {};
    const command = resolveCommand(commandFor(rom.system), values, emulators.corePath);
    const error = await run(command).then(
      () => null,
      (reason: Error) => reason,
    );
    unwatch();
    const opening = unfollow();
    if (opening.failed) {
      throw new Error(`${rom.title} could not be opened. The file may be damaged or incomplete.`);
    }
    if (error && !opening.started) {
      throw new Error(`${rom.title} could not be opened. ${error.message}`);
    }
    if (error) throw error;
    store.markPlayed(path, lastPlayed);
    return { error: null, lastPlayed };
  } catch (error) {
    return { error: (error as Error).message, lastPlayed: null };
  } finally {
    playing = false;
    watcher.resume();
    downloads.resume();
    void clouds?.afterGame(rom, lastPlayed);
    lookNow();
    void takeFocus();
  }
});

mkdirSync(join(DATA, 'profile'), { recursive: true });
app.setPath('userData', join(DATA, 'profile'));
// On Windows, keeps hearing the gamepad with a game in front.
if (process.platform === 'win32') {
  const features = 'CalculateNativeWinOcclusion,EnableWindowsGamingInputDataFetcher';
  app.commandLine.appendSwitch('disable-features', features);
}

app.whenReady().then(async () => {
  if (CONSOLE) {
    gamepads.correct(join(RESOURCES, 'buttons.py'), join(DATA, 'gamepads.json'));
    gamepads.listenTo(join(RESOURCES, 'answers.py'));
    gamepads.onHome = () => pauseMenu?.pause();
  }
  app.dock?.setIcon(ICON);
  emulators = new Emulators(join(DATA, 'emulators'), SYSTEM_FILES, showProgress, CONSOLE);
  ports = await freePorts();
  settings = await prepareSettings(DATA);
  art = new Art(join(DATA, 'art'));
  store = new Store(join(DATA, 'library.db'), ROOT);
  players = new Players(store);
  const extensions = SYSTEMS.flatMap((s) => s.extensions);
  if (hasNew('extensions', extensions)) {
    store.forgetUnknown();
    store.saveSetting('extensions', JSON.stringify(extensions));
  }
  loadCatalogues();
  window = new BaseWindow({
    width: 1280,
    height: 800,
    fullscreen: !WINDOWED && !MAC,
    frame: WINDOWED,
    hasShadow: WINDOWED,
    roundedCorners: WINDOWED,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    title: 'RetroStation',
    icon: ICON,
  });
  page = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      devTools: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });
  page.setBackgroundColor('#000000');
  window.contentView.addChildView(page);
  window.on('focus', () => page.webContents.focus());
  if (!WINDOWED && MAC) window.setSimpleFullScreen(true);
  await placePage(window, page);
  pauseMenu = new PauseMenu(window, ports);
  await pauseMenu.load();
  const search = CONSOLE && !UPDATED ? 'tv' : '';
  await page.webContents.loadFile(join(__dirname, 'index.html'), { search });
  if (CONSOLE) void followSystem();
  if (DEMO) setTimeout(() => send('update'), 5000);
  if (CONSOLE) followNetwork(() => send('network-changed'));
  powerMonitor.on('resume', () => {
    for (const contents of webContents.getAllWebContents()) contents.send('awake');
    clouds?.sync();
    lookNow();
  });
  page.webContents.focus();
});

app.on('window-all-closed', () => app.quit());
