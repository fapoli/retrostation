import { execFile, spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { Network, Wifi } from '../shared.ts';

const run = promisify(execFile);
const ENV = { ...process.env, LC_ALL: 'C.UTF-8' };

const nmcli = async (...args: string[]): Promise<string> =>
  (await run('nmcli', args, { env: ENV, timeout: 60_000 })).stdout;

/** The fields of each line that nmcli prints with `-t`, where a colon in a value has a backslash. */
export const parse = (output: string): string[][] =>
  output
    .split('\n')
    .filter(Boolean)
    .map((line) =>
      line.split(/(?<=(?<!\\)(?:\\\\)*):/).map((field) => field.replace(/\\(.)/g, '$1')),
    );

/** One line per network, the strongest first, from the lines of every antenna. */
export function wifisOf(lines: string[][], known: Set<string>): Wifi[] {
  const found = new Map<string, Wifi>();
  for (const [inUse, name, signal, security] of lines) {
    if (!name) continue;
    const before = found.get(name);
    found.set(name, {
      name,
      signal: Math.max(Number(signal), before?.signal ?? 0),
      locked: Boolean(security),
      known: known.has(name),
      connected: inUse === '*' || Boolean(before?.connected),
    });
  }
  return [...found.values()].sort(
    (a, b) => Number(b.connected) - Number(a.connected) || b.signal - a.signal,
  );
}

/** What went wrong, in plain words. */
export function reason(error: string): string {
  if (/secrets were required|invalid.*(psk|password|key)|property is invalid/i.test(error)) {
    return 'That password is not right.';
  }
  if (/no network with ssid|not.*found/i.test(error)) return 'That network is out of reach.';
  if (/ip configuration/i.test(error)) return 'The network does not answer.';
  return 'It could not connect.';
}

interface Profile {
  id: string;
  name: string;
}

/** The networks that the computer remembers. */
async function profiles(): Promise<Profile[]> {
  const lines = parse(await nmcli('-t', '-f', 'UUID,TYPE', 'connection', 'show'));
  const ids = lines.filter(([, type]) => type === '802-11-wireless').map(([id]) => id);
  return Promise.all(
    ids.map(async (id) => {
      const args = ['-g', '802-11-wireless.ssid', 'connection', 'show', 'uuid', id];
      return { id, name: parse(await nmcli(...args))[0]?.[0] ?? '' };
    }),
  );
}

const DEVICES = '/sys/class/net';

/** Whether a network cable is plugged in, which NetworkManager takes a few seconds to notice. */
async function isPlugged(): Promise<boolean> {
  const wired = (await readdir(DEVICES)).filter((name) => /^e(n|th)/.test(name));
  const carriers = await Promise.all(
    wired.map((name) => readFile(`${DEVICES}/${name}/carrier`, 'utf8').catch(() => '')),
  );
  return carriers.some((carrier) => carrier.trim() === '1');
}

/** Tells each time a cable is plugged in or out, and each time the computer gets an address. */
export function followNetwork(changed: () => void): void {
  const child = spawn('ip', ['-o', 'monitor', 'link', 'address'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  child.on('error', (error) => console.error(error));
  createInterface({ input: child.stdout }).on('line', changed);
  process.once('exit', () => child.kill());
}

/** How the computer is connected. */
export async function network(): Promise<Network> {
  const [devices, connectivity, plugged] = await Promise.all([
    nmcli('-t', '-f', 'TYPE,STATE', 'device').then(parse),
    nmcli('networking', 'connectivity'),
    isPlugged(),
  ]);
  const isOn = (type: string): boolean =>
    devices.some(([kind, state]) => kind === type && state.startsWith('connected'));
  const hasWifi = devices.some(([type, state]) => type === 'wifi' && state !== 'unmanaged');
  const joining = devices.some(
    ([kind, state]) => (kind === 'wifi' || kind === 'ethernet') && state.startsWith('connecting'),
  );
  const internet = !['none', 'limited', 'portal'].includes(connectivity.trim());
  if (plugged && isOn('ethernet'))
    return { by: 'cable', signal: 100, internet, connecting: false, hasWifi };
  if (!isOn('wifi')) return { by: null, signal: 0, internet: false, connecting: joining, hasWifi };
  const list = ['-t', '-f', 'IN-USE,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no'];
  const used = parse(await nmcli(...list)).find(([inUse]) => inUse === '*');
  return { by: 'wifi', signal: Number(used?.[1] ?? 100), internet, connecting: false, hasWifi };
}

/** The Wi-Fi networks in reach. */
export async function wifis(): Promise<Wifi[]> {
  const list = ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list'];
  const [lines, known] = await Promise.all([nmcli(...list).then(parse), profiles()]);
  return wifisOf(lines, new Set(known.map(({ name }) => name)));
}

/** Whether nmcli asked for the password again, which it does when the network refused it. */
export const isRefused = (output: string): boolean =>
  output.split('Passwords or encryption keys are required').length > 2;

/** Connects with a password, which is not in the command because other programs can see those. */
function connectWith(name: string, password: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = ['--ask', '--wait', '40', 'device', 'wifi', 'connect', name];
    const child = spawn('nmcli', args, { env: ENV });
    let output = '';
    child.stdout.on('data', (data) => {
      output += data;
      if (isRefused(output)) child.kill();
    });
    child.stderr.on('data', (data) => (output += data));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(isRefused(output) ? 'Secrets were required' : output)),
    );
    child.stdin.on('error', () => {});
    child.stdin.end(`${password}\n`);
  });
}

/**
 * Connects to a network, which is remembered from then on. When it can't, it goes back to the one
 * there was. Returns what went wrong, if anything.
 */
export async function joinWifi(name: string, password: string | null): Promise<string | null> {
  const before = await profiles();
  const active = parse(await nmcli('-t', '-f', 'UUID,TYPE', 'connection', 'show', '--active'));
  const previous = active.find(([, type]) => type === '802-11-wireless')?.[0];
  const same = before.find((profile) => profile.name === name);
  try {
    if (password !== null) await connectWith(name, password);
    else if (same) await nmcli('--wait', '40', 'connection', 'up', 'uuid', same.id);
    else await nmcli('--wait', '40', 'device', 'wifi', 'connect', name);
    return null;
  } catch (error) {
    const { stderr = '', message } = error as Error & { stderr?: string };
    const ids = new Set(before.map(({ id }) => id));
    for (const { id } of await profiles()) {
      if (!ids.has(id)) await nmcli('connection', 'delete', 'uuid', id);
    }
    if (previous) await nmcli('--wait', '20', 'connection', 'up', 'uuid', previous).catch(() => '');
    return reason(stderr || message);
  }
}

export async function forgetWifi(name: string): Promise<void> {
  for (const profile of await profiles()) {
    if (profile.name === name) await nmcli('connection', 'delete', 'uuid', profile.id);
  }
}
