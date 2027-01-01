import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Remote } from './remote.ts';
import type { States } from './states.ts';

/** The name of the folder of its moments. */
export const NAME = 'PCSX2';
/** How to open a game with it. The settings and the moment to open at go after the program. */
export const COMMAND = ['{pcsx2}', '-nogui', '-batch', '-fullscreen', '{tv}', '--', '{rom}'];

/** The library that it needs from the system. */
const LIBRARY = ['/usr/lib/x86_64-linux-gnu', '/usr/lib64', '/usr/lib'].map((dir) =>
  join(dir, 'libOpenGL.so.0'),
);

/** Whether this computer can run it. */
export const canRun = (): boolean =>
  process.platform === 'linux' && process.arch === 'x64' && LIBRARY.some(existsSync);

/** What it can be asked, by the number that it knows it by. */
const SAVE = 9;
const LOAD = 10;
const SERIAL = 12;
const CODE = 13;
const STATUS = 15;
/** How it says that the game runs or is paused. */
const RUNNING = 0;
const PAUSED = 1;
/** The slot where it leaves the moments. */
const SLOT = 1;
const SUFFIX = `.0${SLOT}.p2s`;

const EVERY = 100;
/** How long a moment takes to appear. Without one by then, it refused to save. */
const APPEARS = 1500;
/** How long a moment may take to be whole. */
const WHOLE = 15_000;
/** How long a game may take to open before it counts as one that can't be opened. */
const OPENS = 30_000;
/** How long it has to close by itself before it is forced to. */
const CLOSES = 15_000;

/** How each button of a DualShock is called in the gamepads. */
const BUTTONS: Record<string, string> = {
  Up: 'DPadUp',
  Right: 'DPadRight',
  Down: 'DPadDown',
  Left: 'DPadLeft',
  Triangle: 'FaceNorth',
  Circle: 'FaceEast',
  Cross: 'FaceSouth',
  Square: 'FaceWest',
  Select: 'Back',
  Start: 'Start',
  L1: 'LeftShoulder',
  L2: '+LeftTrigger',
  R1: 'RightShoulder',
  R2: '+RightTrigger',
  L3: 'LeftStick',
  R3: 'RightStick',
  LUp: '-LeftY',
  LRight: '+LeftX',
  LDown: '+LeftY',
  LLeft: '-LeftX',
  RUp: '-RightY',
  RRight: '+RightX',
  RDown: '+RightY',
  RLeft: '-RightX',
  LargeMotor: 'LargeMotor',
  SmallMotor: 'SmallMotor',
};

/** What changes from one game to another. */
export interface Setup {
  /** The folder with the BIOS. */
  bios: string;
  /** The file of the memory card. */
  card: { dir: string; name: string };
  lines: boolean;
  high: boolean;
}

const pad = (index: number): Record<string, string> => ({
  Type: 'DualShock2',
  ...Object.fromEntries(
    Object.entries(BUTTONS).map(([button, name]) => [button, `SDL-${index}/${name}`]),
  ),
});

/** The settings of the emulator, without anything of its own on the screen. */
export function settingsOf({ bios, card, lines, high }: Setup, biosFile: string): string {
  const sections: Record<string, Record<string, string | number | boolean>> = {
    UI: {
      SettingsVersion: 1,
      SetupWizardIncomplete: false,
      StartFullscreen: true,
      ConfirmShutdown: false,
      PauseOnFocusLoss: true,
      HideMouseCursor: true,
    },
    AutoUpdater: { CheckAtStartup: false },
    Folders: { Bios: bios, MemoryCards: card.dir },
    Filenames: { BIOS: biosFile },
    EmuCore: {
      EnableFastBoot: true,
      EnablePINE: true,
      SaveStateOnShutdown: false,
      WarnAboutUnsafeSettings: false,
    },
    'EmuCore/GS': {
      Renderer: 12,
      VsyncEnable: true,
      upscale_multiplier: high ? 4 : 1,
      TVShader: lines ? 5 : 0,
      OsdMessagesPos: 0,
      OsdPerformancePos: 0,
    },
    MemoryCards: { Slot1_Enable: true, Slot1_Filename: card.name, Slot2_Enable: false },
    InputSources: { Keyboard: false, SDL: true, SDLControllerEnhancedMode: true },
    Pad1: pad(0),
    Pad2: pad(1),
  };
  const parts = Object.entries(sections).map(([name, values]) =>
    [`[${name}]`, ...Object.entries(values).map(([key, value]) => `${key} = ${value}`), ''].join(
      '\n',
    ),
  );
  return parts.join('\n');
}

const MB = 1024 * 1024;

/** The file of the BIOS in a folder that also has what the emulator keeps next to it. */
async function biosIn(dir: string): Promise<string> {
  for (const name of (await readdir(dir).catch(() => [])).sort()) {
    if ((await stat(join(dir, name))).size >= 4 * MB) return name;
  }
  return '';
}

/** Writes the settings for a game in the folder of the emulator, and forgets older moments. */
export async function setUp(dir: string, setup: Setup): Promise<void> {
  await rm(join(dir, 'sstates'), { recursive: true, force: true });
  const folders = [join(dir, 'inis'), join(dir, 'sstates'), setup.card.dir];
  await Promise.all(folders.map((path) => mkdir(path, { recursive: true })));
  await writeFile(join(dir, 'inis', 'PCSX2.ini'), settingsOf(setup, await biosIn(setup.bios)));
}

/** How a zip ends, when nothing is missing. */
const END = Buffer.from('PK\x05\x06', 'latin1');
const END_LENGTH = 22;

async function isWhole(path: string): Promise<boolean> {
  const file = await open(path).catch(() => null);
  if (!file) return false;
  try {
    const { size } = await file.stat();
    if (size < END_LENGTH) return false;
    const { buffer } = await file.read(Buffer.alloc(4), 0, 4, size - END_LENGTH);
    return buffer.equals(END);
  } finally {
    await file.close();
  }
}

/** Controls the game that is open in PCSX2. */
export class Pcsx2 implements Remote {
  readonly pausesAlone = true;
  readonly live = null;
  private readonly states: string;
  private readonly address: string;
  private child: ChildProcess | null = null;
  private socket: Socket | null = null;
  private heard: ((status: string) => void) | null = null;
  /** Takes the answer to what was asked. */
  private answer: ((answer: Buffer | null) => void) | null = null;
  /** Ends when it can be asked something else, as it only hears one thing at a time. */
  private free: Promise<unknown> = Promise.resolve();
  private received = Buffer.alloc(0);
  private openedAt = 0;
  private quitAt: number | null = null;
  private asking = false;

  constructor(dir: string, runtime = process.env.XDG_RUNTIME_DIR ?? tmpdir()) {
    this.states = join(dir, 'sstates');
    this.address = join(runtime, 'pcsx2.sock');
  }

  /** Takes the program once it starts. */
  take(child: ChildProcess): void {
    this.child = child;
  }

  open(heard: (status: string) => void): void {
    this.heard = heard;
    this.openedAt = Date.now();
    this.quitAt = null;
  }

  close(): void {
    this.heard = null;
    this.child = null;
    this.disconnect();
  }

  ask(): void {
    if (this.asking) return;
    this.asking = true;
    void this.status()
      .then((status) => status && this.heard?.(`GET_STATUS ${status}`))
      .finally(() => (this.asking = false));
  }

  private async status(): Promise<string | null> {
    const answer = await this.request(STATUS);
    const state = answer && answer.length >= 4 ? answer.readUInt32LE(0) : null;
    if (state === RUNNING) return 'PLAYING';
    if (state === PAUSED) return 'PAUSED';
    return Date.now() - this.openedAt > OPENS ? 'CONTENTLESS' : null;
  }

  pause(): void {}

  resume(): void {}

  silence(): void {}

  tapSelect(): Promise<void> {
    return Promise.resolve();
  }

  /** It only closes once nobody is connected. */
  quit(): void {
    const now = Date.now();
    if (this.quitAt !== null && now - this.quitAt < CLOSES) return;
    const signal = this.quitAt === null ? 'SIGTERM' : 'SIGKILL';
    this.quitAt = now;
    this.disconnect();
    this.child?.kill(signal);
  }

  async load({ dir, core, name }: States): Promise<void> {
    const [serial, code] = [await this.text(SERIAL), await this.text(CODE)];
    if (!serial || !code) return;
    const slot = join(this.states, `${serial} (${code.toUpperCase()})${SUFFIX}`);
    await copyFile(join(dir, core, `${name}.state`), slot);
    await this.request(LOAD, SLOT);
  }

  async save({ dir, core, name }: States): Promise<boolean> {
    for (const old of await readdir(this.states)) await rm(join(this.states, old));
    if (!(await this.request(SAVE, SLOT))) return false;
    for (let waited = 0; waited < WHOLE && this.heard; waited += EVERY) {
      await wait(EVERY);
      const files = await readdir(this.states);
      if (files.length === 0 && waited >= APPEARS) return false;
      const file = files.find((file) => file.endsWith(SUFFIX));
      if (!file || !(await isWhole(join(this.states, file)))) continue;
      const target = join(dir, core, `${name}.state`);
      await mkdir(dirname(target), { recursive: true });
      await rename(join(this.states, file), target);
      return true;
    }
    return false;
  }

  private async text(what: number): Promise<string | null> {
    const answer = await this.request(what);
    return answer && answer.subarray(4).toString('latin1').replace(/\0.*$/s, '');
  }

  /** Asks for something. Null when it can't answer, like before it is ready. */
  private request(what: number, ...values: number[]): Promise<Buffer | null> {
    const message = Buffer.from([0, 0, 0, 0, what, ...values]);
    message.writeUInt32LE(message.length);
    const answer = this.free.then(() => this.send(message));
    this.free = answer;
    return answer;
  }

  private send(message: Buffer): Promise<Buffer | null> {
    if (!this.heard || this.quitAt !== null) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.answer = resolve;
      this.socket ??= this.connect();
      this.socket.write(message);
    });
  }

  private reply(answer: Buffer | null): void {
    const resolve = this.answer;
    this.answer = null;
    resolve?.(answer);
  }

  private connect(): Socket {
    const socket = connect(this.address);
    const lost = (): void => {
      if (this.socket === socket) this.disconnect();
    };
    socket.on('error', lost);
    socket.on('close', lost);
    socket.on('data', (data) => this.receive(data));
    return socket;
  }

  private disconnect(): void {
    this.socket?.destroy();
    this.socket = null;
    this.received = Buffer.alloc(0);
    this.reply(null);
  }

  /** Each answer starts with its length and whether it went well. */
  private receive(data: Buffer): void {
    this.received = Buffer.concat([this.received, data]);
    while (this.received.length >= 5) {
      const length = this.received.readUInt32LE(0);
      if (length < 5) return this.disconnect();
      if (this.received.length < length) return;
      const answer = this.received.subarray(5, length);
      const good = this.received[4] === 0;
      this.received = this.received.subarray(length);
      this.reply(good ? answer : null);
    }
  }
}
