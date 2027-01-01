import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { GamepadState } from '../shared.ts';

const run = promisify(execFile);

/** How long to keep looking after the last time it was asked, in milliseconds. */
const LOOKING = 8000;
/**
 * How long to search for new gamepads, and to listen in between to the one that was paired, in
 * milliseconds. The radio hardly hears it while it searches.
 */
const SEARCH = 2600;
const LISTEN = 9000;
/** How long to only listen at first, when there is one that was paired, in milliseconds. */
const LISTEN_FIRST = 15_000;
/** How often to go over the gamepads in reach, in milliseconds. */
const EVERY = 600;
/** The longest wait to be told whether a gamepad answers, in milliseconds. */
const PATIENCE = 1500;
/** The signal of the system for a connection that ended because the two sides have different keys. */
const REJECTED = [
  "type='signal'",
  "sender='org.bluez'",
  "interface='org.bluez.Device1'",
  "member='Disconnected'",
  "arg0='org.bluez.Reason.Authentication'",
].join();
/** How many times in a row a key has to be rejected, and how close together, in milliseconds. */
const REJECTIONS = 3;
const TOGETHER = 3000;
/** The longest that pairing takes, in milliseconds. */
const PAIRING = 20_000;
/** How many times to try to connect a gamepad that was just paired. */
const CONNECT = 4;

const bluetoothctl = async (...args: string[]): Promise<string> =>
  (await run('bluetoothctl', args, { timeout: 40_000 })).stdout;

/** The addresses in the list of devices that bluetoothctl prints. */
export const addressesIn = (output: string): string[] =>
  [...output.matchAll(/^Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2})/gm)].map(([, address]) => address);

/** The address of the device that a line of dbus-monitor is about. */
export const addressOf = (line: string): string | undefined =>
  /\bpath=\S*\/dev_((?:[0-9A-F]{2}_){5}[0-9A-F]{2});/.exec(line)?.[1].replaceAll('_', ':');

/** What is known about a device, or nothing when it is no longer there. */
const infoOf = (address: string): Promise<string> => bluetoothctl('info', address).catch(() => '');

const field = (info: string, name: string): string | undefined =>
  new RegExp(`^\\s*${name}: (.+)$`, 'm').exec(info)?.[1];

const isGamepad = (info: string): boolean => field(info, 'Icon') === 'input-gaming';

/** Whether a device says that it can be found by anyone, which Bluetooth LE ones do to be paired. */
const isAsking = (info: string): boolean => {
  const flags = /^\s*AdvertisingFlags:\s*([0-9a-f]{2})\b/m.exec(info)?.[1];
  return flags === undefined || (parseInt(flags, 16) & 0b11) !== 0;
};

/** Whether a device is a gamepad in pairing mode, from what bluetoothctl says about it. */
export const isPairing = (info: string): boolean =>
  isGamepad(info) &&
  field(info, 'Connected') !== 'yes' &&
  field(info, 'RSSI') !== undefined &&
  isAsking(info);

/**
 * Opens bluetoothctl to write commands to it. Only this way does it confirm what a device asks to
 * be paired.
 */
function openBluetoothctl(stdout: 'pipe' | 'ignore'): ChildProcess {
  const session = spawn('bluetoothctl', ['--agent', 'NoInputNoOutput'], {
    stdio: ['pipe', stdout, 'ignore'],
  });
  session.on('error', () => {});
  session.stdin!.on('error', () => {});
  return session;
}

/** Pairs a device that was found. Returns whether it could. */
export function pairWith(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const session = openBluetoothctl('pipe');
    const late = setTimeout(() => session.kill(), PAIRING);
    let said = '';
    session.stdout!.on('data', (more: Buffer) => {
      said += more.toString();
      if (/Pairing successful|Failed to pair|not available/.test(said)) session.kill();
    });
    session.on('close', () => {
      clearTimeout(late);
      resolve(said.includes('Pairing successful'));
    });
    session.stdin!.write(`pair ${address}\n`);
  });
}

/** Pairs the Bluetooth gamepads in pairing mode, on a computer that only runs RetroStation. */
export class Gamepads {
  private scan: ChildProcess | null = null;
  private stop: NodeJS.Timeout | undefined;
  /** When the search can start again. */
  private listenUntil: number | null = null;
  private pairedAt = 0;
  private buttons: ChildProcess | null = null;
  /** Whether the script can make a gamepad rumble. */
  private rumbles = false;
  private answers: ChildProcess | null = null;
  /** The question that is being answered. */
  private asking: Promise<void> | null = null;
  private hear: (said: string) => void = () => {};
  /** Whether the home button of a gamepad is being held, which turns it off. */
  private held = false;
  /** Whether a gamepad was turned off, until one answers or connects. */
  private silent = false;
  private wasConnected = false;
  private busy = false;
  /** Whether one was paired before, or null until it is looked up. */
  private known: boolean | null = null;
  private pairing: string | null = null;
  /** When each gamepad rejected its key, by its address. */
  private rejections = new Map<string, number[]>();

  /** Called when the home button of a gamepad is pressed for a moment. */
  onHome: () => void = () => {};

  /** Keeps the buttons right with a script, which keeps what it learns in a file. */
  correct(script: string, file: string): void {
    const buttons = spawn('python3', [script, file], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.buttons = buttons;
    buttons.stdin.on('error', () => {});
    buttons.stdout.on('data', (said: Buffer) => {
      for (const line of said.toString().trim().split('\n')) {
        if (line === 'home') this.onHome();
        else if (line === 'held' || line === 'released') this.held = line === 'held';
        else this.rumbles = line === 'yes';
      }
    });
    buttons.on('error', () => {});
    buttons.on('close', () => {
      this.rumbles = false;
      this.held = false;
      setTimeout(() => this.correct(script, file), 5000).unref();
    });
  }

  /**
   * Makes the gamepad in use rumble for some milliseconds, after which it stops by itself. False if
   * it has to be done in another way.
   */
  tick(duration: number): boolean {
    if (this.rumbles) this.buttons?.stdin?.write(`${Math.round(duration)}\n`);
    return this.rumbles;
  }

  /** Asks the gamepads whether they are still there with a script. */
  listenTo(script: string): void {
    const answers = spawn('python3', [script], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.answers = answers;
    answers.stdin.on('error', () => {});
    createInterface(answers.stdout).on('line', (line) => this.hear(line));
    answers.on('error', () => {});
    answers.on('close', () => {
      this.answers = null;
      this.hear('yes');
      this.silent = false;
    });
  }

  /** Forgets the gamepads that were paired with another computer since, to pair them again. */
  watchKeys(): void {
    const monitor = spawn('dbus-monitor', ['--system', REJECTED], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    createInterface(monitor.stdout).on('line', (line) => {
      const address = addressOf(line);
      if (address) void this.reject(address).catch((error: Error) => console.error(error.message));
    });
    monitor.on('error', () => {});
    monitor.on('close', () => setTimeout(() => this.watchKeys(), 5000).unref());
  }

  private async reject(address: string): Promise<void> {
    const now = Date.now();
    const recent = (this.rejections.get(address) ?? []).filter((at) => now - at < TOGETHER);
    this.rejections.set(address, [...recent, now]);
    if (recent.length + 1 < REJECTIONS) return;
    this.rejections.delete(address);
    const info = await infoOf(address);
    if (!isGamepad(info) || field(info, 'Paired') !== 'yes') return;
    await bluetoothctl('remove', address);
    this.known = null;
    if (this.listenUntil !== null) this.listenUntil = Date.now();
  }

  /**
   * Asks whether some gamepad answers. The script has to be asked without gamepads too, to know when
   * they leave.
   */
  private ask(): Promise<void> {
    if (!this.answers) return Promise.resolve();
    this.asking ??= new Promise<void>((resolve) => {
      const late = setTimeout(() => this.hear('maybe'), PATIENCE);
      this.hear = (said) => {
        clearTimeout(late);
        this.asking = null;
        this.hear = () => {};
        if (said === 'yes') this.silent = false;
        else if (said === 'no' && this.held) this.silent = true;
        resolve();
      };
      this.answers!.stdin!.write('?\n');
    });
    return this.asking;
  }

  async state(): Promise<GamepadState> {
    await this.ask();
    const connected = await this.any();
    if (connected && !this.wasConnected) this.silent = false;
    this.wasConnected = connected;
    if (!connected) this.known ??= await this.remembers().catch(() => false);
    const { silent, known, pairing } = this;
    return { connected, silent, known: known ?? false, pairing };
  }

  private async remembers(): Promise<boolean> {
    const paired = addressesIn(await bluetoothctl('devices', 'Paired'));
    const infos = await Promise.all(paired.map(infoOf));
    return infos.some(isGamepad);
  }

  /** Whether there is a gamepad connected, with a cable or without. */
  async any(): Promise<boolean> {
    const files = await readdir('/dev/input').catch(() => []);
    return files.some((file) => /^js\d+$/.test(file));
  }

  /** Connects a gamepad that was just paired. False if it isn't paired or its buttons never come. */
  private async connect(address: string): Promise<boolean> {
    for (let i = 0; i < CONNECT; i++) {
      if (field(await infoOf(address), 'Paired') !== 'yes') return false;
      await bluetoothctl('--timeout', '10', 'connect', address).catch(() => {});
      if (await this.appears()) return true;
    }
    return false;
  }

  /** Waits for the buttons of a gamepad. */
  private async appears(): Promise<boolean> {
    for (let i = 0; i < 25; i++) {
      if (await this.any()) return true;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return false;
  }

  /** Looks for a while for a gamepad in pairing mode. */
  look(): void {
    clearTimeout(this.stop);
    this.stop = setTimeout(() => this.rest(), LOOKING);
    const now = Date.now();
    this.listenUntil ??= this.known ? now + LISTEN_FIRST : now;
    if (now >= this.listenUntil && !this.pairing) this.scan ??= this.startScan();
    if (now - this.pairedAt < EVERY) return;
    this.pairedAt = now;
    void this.pair().catch((error: Error) => console.error(error.message));
  }

  /** Stops looking. */
  rest(): void {
    clearTimeout(this.stop);
    this.listenUntil = null;
    if (this.busy) {
      this.stop = setTimeout(() => this.rest(), 1000);
      return;
    }
    this.scan?.kill();
    this.scan = null;
    this.pairing = null;
  }

  /** Stops searching for a while, as the radio does one thing at a time. */
  private listen(): void {
    this.listenUntil = Date.now() + LISTEN;
    this.scan?.kill();
  }

  private startScan(): ChildProcess {
    const scan = openBluetoothctl('ignore');
    scan.on('close', () => {
      if (this.scan === scan) this.scan = null;
    });
    scan.stdin!.write('scan on\n');
    setTimeout(() => {
      if (this.scan !== scan || this.pairing || !this.known) return;
      this.listen();
    }, SEARCH);
    return scan;
  }

  private async pair(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      let known = false;
      for (const address of addressesIn(await bluetoothctl('devices'))) {
        const info = await infoOf(address);
        if (isPairing(info)) await this.pairOne(address, info);
        else if (isGamepad(info) && field(info, 'Paired') === 'yes') {
          known = true;
          if (field(info, 'Connected') === 'yes') this.listen();
        }
      }
      this.known = known;
    } finally {
      this.busy = false;
    }
  }

  /**
   * Pairs a gamepad. One that was paired before has forgotten this computer if it asks again, so
   * the computer forgets it too, and pairs it when it is found again.
   */
  private async pairOne(address: string, info: string): Promise<void> {
    this.pairing = field(info, 'Name') ?? 'your gamepad';
    if (field(info, 'Paired') === 'yes') {
      await bluetoothctl('remove', address);
      return;
    }
    this.scan?.kill();
    try {
      if (!(await pairWith(address))) console.error(`${address} couldn't be paired`);
      await bluetoothctl('trust', address);
    } catch (error) {
      console.error((error as Error).message);
    }
    try {
      if (!(await this.connect(address))) await bluetoothctl('remove', address);
    } catch (error) {
      console.error((error as Error).message);
    } finally {
      this.pairing = null;
    }
  }
}
