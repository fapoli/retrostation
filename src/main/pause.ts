import {
  BrowserWindow,
  globalShortcut,
  ipcMain,
  systemPreferences,
  type BaseWindow,
} from 'electron';
import { join } from 'node:path';
import type { PauseChoice, PausedGame, Saving } from '../shared.ts';
import { Opening } from './opening.ts';
import type { Remote } from './remote.ts';
import { RetroArch, type Ports } from './retroarch.ts';
import { SavingMessage } from './saving.ts';
import { savedAt, takeMoment, type States } from './states.ts';

const MAC = process.platform === 'darwin';
const EVERY = 100;
/** How long RetroArch takes to continue by itself when it comes back to the front. */
const SETTLE = 400;
const RETRY = 400;
/** How many times it tries to save. */
const TRIES = 3;
/** How long a game that could not be saved goes on before trying again. */
const GOES_ON = 2000;
/** How long the sound takes to stop. */
const SILENCE = 250;
/** The least that it says that it is saving. */
const LEAST = 800;
/** How long it says how that went. */
const SAID = 1800;

const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));

/** What a game has to open again for. */
export interface Change {
  lines?: boolean;
  high?: boolean;
  disc?: number;
}

/** The game that is being played. */
export interface PlayedGame extends Omit<PausedGame, 'savedAt'> {
  states: States;
  /** What controls its emulator, when it isn't RetroArch. */
  remote?: Remote;
  /** Called when the player turns the lines of an old TV on or off. */
  onLines(lines: boolean): void;
  /**
   * Called when the game is about to close to open again, with what the player changed and the
   * moment to open at. Without a moment, it starts from the beginning.
   */
  onAgain(change: Change, moment: string | null): void;
  /** Called when the player exits, with the file of the moment the game was left at. */
  onLeft(moment: string): void;
  /** Called once the game runs. */
  onRunning(): void;
}

/**
 * The menu over a paused game. The emulator does the pausing: this asks it all the time whether it
 * is paused, shows a window over the game when it is, and sends back what was chosen. PCSX2 pauses
 * when this window takes the keyboard, so for it the window goes first.
 *
 * On macOS the window is always there, only invisible: the system sometimes brings another program
 * to the front when a window like this one is hidden. The game keeps the keyboard, and the add-on
 * loaded into RetroArch passes on the keys. On other systems the window takes the keyboard.
 */
export class PauseMenu {
  private readonly owner: BaseWindow;
  private readonly retroArch: RetroArch;
  private remote: Remote;
  private readonly window: BrowserWindow;
  /** Changes with each game, to notice when the one of before closed. */
  private session: symbol | null = null;
  private game: PlayedGame | null = null;
  private opening = new Opening();
  /** Since when the game is in front. RetroArch also pauses when it isn't. */
  private frontSince: number | null = null;
  /** When RetroArch was last told to continue. */
  private resumedAt = 0;
  /** What is said over the game about saving it. */
  private saving: Saving | null = null;
  private message: SavingMessage | null = null;
  /** While away, the game is paused but the player went to another program. */
  private state: 'playing' | 'paused' | 'away' | 'resuming' | 'reopening' | 'exiting' = 'playing';
  /** Whether the game was running when it last answered. */
  private running = false;

  constructor(owner: BaseWindow, ports: Ports) {
    this.owner = owner;
    this.retroArch = new RetroArch(ports);
    this.remote = this.retroArch;
    this.window = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      skipTaskbar: true,
      ...(MAC && { type: 'panel', focusable: false }),
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        devTools: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    this.window.setAlwaysOnTop(true);
    ipcMain.on('pause-choice', (_, choice: PauseChoice) => void this.choose(choice));
    ipcMain.on('tap-select', () => this.tapSelect());
    owner.on('closed', () => this.window.destroy());
    if (MAC) this.keepInvisible();
    else this.window.on('blur', () => this.leave());
  }

  private keepInvisible(): void {
    this.window.setIgnoreMouseEvents(true);
    this.window.setHiddenInMissionControl(true);
    this.window.setOpacity(0);
    systemPreferences.subscribeNotification('com.retrostation.key', (_, info) => this.onKey(info));
    systemPreferences.subscribeNotification('com.retrostation.game', (_, { front }) => {
      this.frontSince = front ? Date.now() : null;
      if (front || this.state !== 'paused') return;
      this.state = 'playing';
      this.hide();
    });
  }

  async load(): Promise<void> {
    await this.window.loadFile(join(__dirname, 'pause.html'));
    if (MAC) this.window.showInactive();
  }

  /**
   * Follows the game that is opening. Returns how to stop when it closes, which tells how the
   * opening went.
   */
  follow(game: PlayedGame): () => Opening {
    this.game = game;
    this.opening = new Opening();
    this.session = Symbol(game.title);
    const remote = game.remote ?? this.retroArch;
    this.remote = remote;
    this.state = 'playing';
    this.running = false;
    this.frontSince = null;
    remote.open((status) => this.onStatus(status));
    this.hearKeyboard(true);
    const timer = setInterval(
      () => (this.state === 'exiting' ? remote.quit() : remote.ask()),
      EVERY,
    );
    return () => {
      clearInterval(timer);
      this.hearKeyboard(false);
      remote.close();
      this.session = null;
      this.say(null);
      this.hide();
      return this.opening;
    };
  }

  /** Hears the key that pauses, for the emulators that don't show this menu by themselves. */
  private hearKeyboard(hear: boolean): void {
    if (!this.remote.pausesAlone) return;
    globalShortcut.unregister('Escape');
    if (hear) globalShortcut.register('Escape', () => this.pause());
  }

  /** Pauses the game, which shows the menu. */
  pause(): void {
    if (this.state !== 'playing' || !this.opening.started) return;
    if (!this.remote.pausesAlone) return this.remote.pause();
    this.state = 'paused';
    this.hearKeyboard(false);
    this.show();
  }

  private tapSelect(): void {
    if (this.state === 'playing') void this.remote.tapSelect();
  }

  private onStatus(status: string): void {
    if (this.state === 'exiting') return;
    const isFirst = !this.opening.started;
    this.opening.hear(status);
    if (isFirst && this.opening.started) this.game!.onRunning();
    this.running = status.startsWith('GET_STATUS PLAYING');
    if (this.opening.failed) {
      this.state = 'exiting';
    } else if (this.state === 'reopening') {
      if (!this.running && Date.now() - this.resumedAt > RETRY) this.continue();
    } else if (this.running) {
      if (this.state === 'paused' && this.remote.pausesAlone) return;
      if (this.state === 'paused') this.hide();
      this.state = 'playing';
    } else if (this.state === 'resuming') {
      if (Date.now() - this.resumedAt > RETRY) this.continue();
    } else if (status.startsWith('GET_STATUS PAUSED') && this.state === 'playing') {
      if (this.remote.pausesAlone) return;
      if (MAC && (this.frontSince === null || Date.now() - this.frontSince < SETTLE)) return;
      this.state = 'paused';
      this.show();
    }
  }

  private show(): void {
    if (this.window.isDestroyed()) return;
    this.message ??= new SavingMessage(this.owner);
    this.window.setBounds(this.owner.getBounds());
    const { title, logo, art, artHeight, discs, picture, states } = this.game!;
    const game: PausedGame = {
      title,
      logo,
      art,
      artHeight,
      discs,
      picture,
      savedAt: savedAt(states),
    };
    if (!MAC) {
      this.window.show();
      this.window.focus();
      this.window.webContents.send('paused', game);
      return;
    }
    this.window.setOpacity(1);
    this.window.webContents.send('paused', game);
    systemPreferences.postNotification('com.retrostation.menu', { open: true }, true);
  }

  private hide(): void {
    if (this.window.isDestroyed()) return;
    if (this.session) this.hearKeyboard(true);
    this.window.webContents.send('paused', null);
    if (!MAC) return this.window.hide();
    systemPreferences.postNotification('com.retrostation.menu', { open: false }, true);
    this.window.setOpacity(0);
  }

  /** Hides the menu when the player goes to another program. The game stays paused. */
  private leave(): void {
    if (this.state !== 'paused') return;
    this.state = 'away';
    this.hide();
  }

  /** The game has the keyboard, so it passes on the keys pressed while the menu is open. */
  private onKey({ key, down }: Record<string, unknown>): void {
    if (this.window.isDestroyed() || this.state === 'playing') return;
    this.window.webContents.send('key', key, Boolean(down));
  }

  private async choose(choice: PauseChoice): Promise<void> {
    if (this.state !== 'paused') return;
    if (choice === 'lines') return this.changeLines();
    if (choice === 'high') return this.leaveFor({ high: !this.game!.picture.high });
    if (choice === 'exit') return this.exit();
    const { live } = this.remote;
    if (choice === 'restart' && !live) return this.openAgain({}, null);
    if (typeof choice === 'number' && !live) return this.leaveFor({ disc: choice });
    if (choice === 'load') await this.remote.load(this.game!.states).catch(console.error);
    if (choice === 'restart') await live!.restart();
    this.resume();
    if (choice === 'save') await this.save();
    if (typeof choice === 'number') await this.changeDisc(choice);
  }

  /** Turns the lines of an old TV on or off, behind the menu. */
  private async changeLines(): Promise<void> {
    const { picture, onLines } = this.game!;
    if (picture.lines === null) return;
    if (!this.remote.live) return this.leaveFor({ lines: !picture.lines });
    picture.lines = !picture.lines;
    this.remote.live.changeLines();
    onLines(picture.lines);
  }

  /** Saves the moment behind the menu, for the game to open there. Null if it could not. */
  private async leaveAt(): Promise<string | null> {
    this.state = 'reopening';
    if (!this.remote.pausesAlone) this.continue();
    return takeMoment(this.game!.states, () => this.write()).catch((error: Error) => {
      console.error(error);
      return null;
    });
  }

  /** Closes the game without a sound, after saving the moment it is left at. */
  private async exit(): Promise<void> {
    const { onLeft } = this.game!;
    const { session } = this;
    this.remote.silence();
    await wait(SILENCE);
    const moment = await this.leaveAt();
    if (moment) onLeft(moment);
    if (this.session === session) this.state = 'exiting';
  }

  /** Closes the game to open it again. */
  private openAgain(change: Change, moment: string | null): void {
    this.game!.onAgain(change, moment);
    this.state = 'exiting';
  }

  /** Closes the game to open it again at the same moment with something changed. */
  private async leaveFor(change: Change): Promise<void> {
    const { session } = this;
    const moment = await this.leaveAt();
    if (this.session !== session) return;
    if (moment) return this.openAgain(change, moment);
    this.state = 'playing';
    this.hide();
    this.say('failed');
    await wait(SAID);
    if (this.session === session) this.say(null);
  }

  /** Waits until the game runs, as RetroArch ignores some commands before. False if it closed. */
  private async playing(): Promise<boolean> {
    const ready = (): boolean =>
      this.running && (this.state === 'playing' || this.state === 'reopening');
    while (this.session && !ready()) await wait(EVERY);
    return this.session !== null;
  }

  /** Saves the moment, and says over the game how it goes. */
  private async save(): Promise<void> {
    if (this.saving) return;
    const { session } = this;
    this.say('saving');
    const [saved] = await Promise.all([this.write(), wait(LEAST)]);
    if (this.session !== session) return;
    this.say(saved ? 'saved' : 'failed');
    await wait(SAID);
    if (this.session === session) this.say(null);
  }

  /** Writes the moment. True once it is on the disk. */
  private async write(): Promise<boolean> {
    const { session, remote } = this;
    for (let tries = 0; tries < TRIES; tries++) {
      if (!remote.pausesAlone && !(await this.playing())) return false;
      if (await remote.save(this.game!.states)) return true;
      if (this.session !== session) return false;
      if (!remote.pausesAlone) continue;
      this.hide();
      await wait(GOES_ON);
    }
    return false;
  }

  private say(saving: Saving | null): void {
    this.saving = saving;
    this.message?.say(saving);
  }

  private async changeDisc(disc: number): Promise<void> {
    for (const step of this.remote.live!.changeDisc(disc, this.game!.discs)) {
      if (!(await this.playing())) return;
      await step();
    }
  }

  private resume(): void {
    this.state = 'resuming';
    this.hide();
    this.continue();
  }

  /** Sent again if the game is still paused after a while. */
  private continue(): void {
    this.resumedAt = Date.now();
    this.remote.resume();
  }
}
