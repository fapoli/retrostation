import { BrowserWindow, ipcMain, systemPreferences, type BaseWindow } from 'electron';
import { createSocket, type Socket } from 'node:dgram';
import { once } from 'node:events';
import { join } from 'node:path';
import type { PauseChoice, PausedGame, Saving } from '../shared.ts';
import { Opening } from './opening.ts';
import { SavingMessage } from './saving.ts';
import { savedAt } from './states.ts';

const HOST = '127.0.0.1';
const MAC = process.platform === 'darwin';
const EVERY = 100;
/** How long RetroArch takes to continue by itself when it comes back to the front. */
const SETTLE = 400;
const RETRY = 400;
/** The time between commands, so that RetroArch takes each one as a new press. */
const STEP = 250;
/** How long saving may take before trying again. */
const SAVING = 1500;
/** The least that it says that it is saving. */
const LEAST = 800;
/** How long it says how that went. */
const SAID = 1800;

export async function freePorts(): Promise<Ports> {
  const [commands, pad] = await Promise.all([freePort(), freePort()]);
  return { commands, pad };
}

const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));

/** The game that is being played. */
export interface PlayedGame extends Omit<PausedGame, 'savedAt'> {
  /** Where the moments of its console are saved, and its name there. */
  states: { dir: string; core: string; name: string };
}

/** How long a command is repeated, so that RetroArch doesn't miss it, and how often. */
const HOLD = 34;
const AGAIN = 3;
/** How long Select is pressed in the game. */
const TAP = 60;
/** The numbers of a gamepad and of its Select button in RetroArch. */
const JOYPAD = 1;
const SELECT = 2;

/** Where RetroArch listens for commands, and for the buttons pressed by another program. */
export interface Ports {
  commands: number;
  pad: number;
}

/** A port that nothing uses. */
async function freePort(): Promise<number> {
  const socket = createSocket('udp4').bind(0, HOST);
  await once(socket, 'listening');
  const { port } = socket.address();
  socket.close();
  return port;
}

/**
 * The menu over a paused game. RetroArch does the pausing: this asks it all the time whether it is
 * paused, shows a see-through window over the game when it is, and sends back what was chosen.
 *
 * On macOS the window is always there, only invisible: the system sometimes brings another program
 * to the front when a window like this one is hidden. The game keeps the keyboard, and the add-on
 * loaded into RetroArch passes on the keys. On other systems the window takes the keyboard.
 */
export class PauseMenu {
  private readonly owner: BaseWindow;
  private readonly ports: Ports;
  private readonly window: BrowserWindow;
  private socket: Socket | null = null;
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
  private state: 'playing' | 'paused' | 'away' | 'resuming' | 'exiting' = 'playing';

  constructor(owner: BaseWindow, ports: Ports) {
    this.owner = owner;
    this.ports = ports;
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
    ipcMain.on('tap-select', () => void this.tapSelect());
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
    const socket = createSocket('udp4');
    this.socket = socket;
    this.state = 'playing';
    this.frontSince = null;
    socket.on('error', (error) => console.error(error));
    socket.on('message', (message) => this.onStatus(message.toString()));
    const timer = setInterval(
      () => (this.state === 'exiting' ? this.press('QUIT') : this.send('GET_STATUS')),
      EVERY,
    );
    return () => {
      clearInterval(timer);
      socket.close();
      this.socket = null;
      this.say(null);
      this.hide();
      return this.opening;
    };
  }

  /** Pauses the game, which shows the menu. */
  pause(): void {
    if (this.state === 'playing') this.press('PAUSE_TOGGLE');
  }

  private send(command: string): void {
    this.socket?.send(command, this.ports.commands, HOST);
  }

  /**
   * Sends a command that RetroArch takes as a key, held down for a moment so it isn't missed. On
   * macOS the add-on does the holding.
   */
  private press(command: string): void {
    if (MAC) return this.send(`HOLD ${command}`);
    this.send(command);
    const timer = setInterval(() => this.send(command), AGAIN);
    setTimeout(() => clearInterval(timer), HOLD);
  }

  /** Presses Select in the game. The gamepad's own is only for shortcuts. */
  private async tapSelect(): Promise<void> {
    if (MAC || this.state !== 'playing') return;
    for (const down of [1, 0]) {
      const message = Buffer.alloc(20);
      message.writeInt32LE(JOYPAD, 4);
      message.writeInt32LE(SELECT, 12);
      message.writeUInt16LE(down, 16);
      this.socket?.send(message, this.ports.pad, HOST);
      await wait(TAP);
    }
  }

  private onStatus(status: string): void {
    if (this.state === 'exiting') return;
    this.opening.hear(status);
    if (this.opening.failed) {
      this.state = 'exiting';
    } else if (status.startsWith('GET_STATUS PLAYING')) {
      if (this.state === 'paused') this.hide();
      this.state = 'playing';
    } else if (this.state === 'resuming') {
      if (Date.now() - this.resumedAt > RETRY) this.continue();
    } else if (status.startsWith('GET_STATUS PAUSED') && this.state === 'playing') {
      if (MAC && (this.frontSince === null || Date.now() - this.frontSince < SETTLE)) return;
      this.state = 'paused';
      this.show();
    }
  }

  private show(): void {
    if (this.window.isDestroyed()) return;
    this.message ??= new SavingMessage(this.owner);
    this.window.setBounds(this.owner.getBounds());
    const { title, logo, discs, states } = this.game!;
    const game: PausedGame = {
      title,
      logo,
      discs,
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
    if (choice === 'exit') {
      this.state = 'exiting';
      return;
    }
    if (choice === 'load') this.send('LOAD_STATE_SLOT 0');
    if (choice === 'restart') {
      this.press('RESET');
      await wait(STEP);
    }
    this.resume();
    if (choice === 'save') await this.save();
    if (typeof choice === 'number') await this.changeDisc(choice);
  }

  /** Waits until the game runs, as RetroArch ignores some commands before. False if it closed. */
  private async playing(): Promise<boolean> {
    while (this.socket && this.state !== 'playing') await wait(EVERY);
    return this.socket !== null;
  }

  /** Saves the moment, and says over the game how it goes. */
  private async save(): Promise<void> {
    if (this.saving) return;
    const socket = this.socket;
    this.say('saving');
    const [saved] = await Promise.all([this.write(), wait(LEAST)]);
    if (this.socket !== socket) return;
    this.say(saved ? 'saved' : 'failed');
    await wait(SAID);
    if (this.socket === socket) this.say(null);
  }

  /** Writes the moment. True once it is on the disk and has stopped changing. */
  private async write(): Promise<boolean> {
    const { states } = this.game!;
    const before = savedAt(states);
    for (let tries = 0; tries < 3; tries++) {
      if (!(await this.playing())) return false;
      this.press('SAVE_STATE');
      let last = before;
      for (let waited = 0; waited < SAVING; waited += EVERY) {
        await wait(EVERY);
        const now = savedAt(states);
        if (now !== before && now === last) return true;
        last = now;
      }
    }
    return false;
  }

  private say(saving: Saving | null): void {
    this.saving = saving;
    this.message?.say(saving);
  }

  /** Opens the tray, goes back to the first disc, forward to the one wanted, and closes it. */
  private async changeDisc(disc: number): Promise<void> {
    const back = Array<string>(this.game!.discs - 1).fill('DISK_PREV');
    const forward = Array<string>(disc).fill('DISK_NEXT');
    for (const command of ['DISK_EJECT_TOGGLE', ...back, ...forward, 'DISK_EJECT_TOGGLE']) {
      if (!(await this.playing())) return;
      this.press(command);
      await wait(STEP);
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
    this.press('PAUSE_TOGGLE');
  }
}
