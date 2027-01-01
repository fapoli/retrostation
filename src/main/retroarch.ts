import { createSocket, type Socket } from 'node:dgram';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import type { Remote } from './remote.ts';
import { savedAt, type States } from './states.ts';

const HOST = '127.0.0.1';
const MAC = process.platform === 'darwin';
/** How often to look whether the moment is on the disk. */
const EVERY = 100;
/** The time between commands, so that RetroArch takes each one as a new press. */
const STEP = 250;
/** How long saving may take before trying again. */
const SAVING = 10_000;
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

export async function freePorts(): Promise<Ports> {
  const [commands, pad] = await Promise.all([freePort(), freePort()]);
  return { commands, pad };
}

/** Controls the game that is open in RetroArch. */
export class RetroArch implements Remote {
  readonly pausesAlone = false;
  private readonly ports: Ports;
  private socket: Socket | null = null;

  constructor(ports: Ports) {
    this.ports = ports;
  }

  open(heard: (status: string) => void): void {
    this.socket = createSocket('udp4');
    this.socket.on('error', (error) => console.error(error));
    this.socket.on('message', (message) => heard(message.toString()));
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }

  ask(): void {
    this.send('GET_STATUS');
  }

  pause(): void {
    this.press('PAUSE_TOGGLE');
  }

  resume(): void {
    this.press('PAUSE_TOGGLE');
  }

  silence(): void {
    this.press('MUTE');
  }

  quit(): void {
    this.press('QUIT');
  }

  load(): Promise<void> {
    this.send('LOAD_STATE_SLOT 0');
    return Promise.resolve();
  }

  async save(states: States): Promise<boolean> {
    const before = savedAt(states);
    this.press('SAVE_STATE');
    let last = before;
    for (let waited = 0; waited < SAVING; waited += EVERY) {
      await wait(EVERY);
      const now = savedAt(states);
      if (now !== before && now === last) return true;
      last = now;
    }
    return false;
  }

  /** Presses Select in the game. The gamepad's own is only for shortcuts. */
  async tapSelect(): Promise<void> {
    if (MAC) return;
    for (const down of [1, 0]) {
      const message = Buffer.alloc(20);
      message.writeInt32LE(JOYPAD, 4);
      message.writeInt32LE(SELECT, 12);
      message.writeUInt16LE(down, 16);
      this.socket?.send(message, this.ports.pad, HOST);
      await wait(TAP);
    }
  }

  readonly live = {
    restart: async (): Promise<void> => {
      this.press('RESET');
      await wait(STEP);
    },
    changeLines: (): void => this.press('SHADER_TOGGLE'),
    /** Opens the tray, goes back to the first disc, forward to the one wanted, and closes it. */
    changeDisc: (disc: number, discs: number): (() => Promise<void>)[] => {
      const back = Array<string>(discs - 1).fill('DISK_PREV');
      const forward = Array<string>(disc).fill('DISK_NEXT');
      const commands = ['DISK_EJECT_TOGGLE', ...back, ...forward, 'DISK_EJECT_TOGGLE'];
      return commands.map((command) => async () => {
        this.press(command);
        await wait(STEP);
      });
    },
  };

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
}
