import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { addressOf, Gamepads, pairWith } from '../src/main/gamepads.ts';
import { gamepadBack } from '../src/renderer/gamepad.ts';

/** A bluetoothctl where one device is slow to describe and another one is no longer there. */
const BLUETOOTHCTL = `#!/bin/sh
case "$*" in
  "--agent NoInputNoOutput") echo start >> "$LOG"; trap 'echo end >> "$LOG"; exit' TERM
    while :; do sleep 0.1; done ;;
  "devices Paired") echo 'Device CC:CC:CC:CC:CC:CC Mine' ;;
  devices) printf 'Device AA:AA:AA:AA:AA:AA Gone\\nDevice BB:BB:BB:BB:BB:BB Slow\\n'
    printf 'Device CC:CC:CC:CC:CC:CC Mine\\n' ;;
  "info AA"*) exit 1 ;;
  "info BB"*) sleep 3; echo ' Name: Slow' ;;
  "info CC"*) printf ' Name: Mine\\n Icon: input-gaming\\n Paired: yes\\n Connected: no\\n' ;;
esac
`;

test(
  'ends the search on time while it goes over the devices',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
    const { PATH } = process.env;
    const log = join(dir, 'log');
    Object.assign(process.env, { PATH: dir + delimiter + PATH, LOG: log });
    const gamepads = new Gamepads();
    t.after(async () => {
      gamepads.rest();
      process.env.PATH = PATH;
      await rm(dir, { recursive: true });
    });
    await writeFile(join(dir, 'bluetoothctl'), BLUETOOTHCTL);
    await chmod(join(dir, 'bluetoothctl'), 0o755);

    const state = gamepads.state();
    gamepads.look();
    assert.equal((await state).known, true);
    await wait(3500);
    assert.equal(await readFile(log, 'utf8'), 'start\nend\n');
    gamepads.look();
    await wait(200);
    assert.equal(await readFile(log, 'utf8'), 'start\nend\n');
  },
);

test('waits only for a while for a gamepad when nobody answers', async () => {
  const window = { retrostation: { gamepad: () => new Promise(() => {}) } };
  Object.assign(globalThis, { window });
  const start = Date.now();
  await gamepadBack(start - 4700);
  assert.ok(Date.now() - start < 1000);
});

/** A dbus-monitor where one gamepad rejects its key three times and another one only once. */
const DBUS_MONITOR = `#!/bin/sh
say() {
  echo "signal time=1.5 sender=:1.9 -> destination=(null destination) serial=7 path=/org/bluez/hci0/dev_$1; interface=org.bluez.Device1; member=Disconnected"
  echo '   string "org.bluez.Reason.Authentication"'
}
say CC_CC_CC_CC_CC_CC
for i in 1 2 3; do say DD_DD_DD_DD_DD_DD; done
exec sleep 4
`;

test(
  'forgets a gamepad that was paired with another computer',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
    const { PATH } = process.env;
    const log = join(dir, 'log');
    Object.assign(process.env, { PATH: dir + delimiter + PATH, LOG: log });
    t.after(async () => {
      process.env.PATH = PATH;
      await rm(dir, { recursive: true });
    });
    const device = "printf ' Icon: input-gaming\\n Paired: yes\\n'";
    const bluetoothctl = `#!/bin/sh\n[ "$1" = info ] && ${device}\n[ "$1" = remove ] && echo "$2" >> "$LOG"\nexit 0\n`;
    await writeFile(join(dir, 'bluetoothctl'), bluetoothctl, { mode: 0o755 });
    await writeFile(join(dir, 'dbus-monitor'), DBUS_MONITOR, { mode: 0o755 });
    new Gamepads().watchKeys();
    let forgotten = '';
    for (let i = 0; i < 100 && !forgotten; i++) {
      await wait(100);
      forgotten = await readFile(log, 'utf8').catch(() => '');
    }
    assert.equal(forgotten, 'DD:DD:DD:DD:DD:DD\n');
  },
);

test('reads which device a signal is about', () => {
  const line = 'signal sender=:1.9 path=/org/bluez/hci0/dev_5C_BA_37_00_00_08; interface=x';
  assert.equal(addressOf(line), '5C:BA:37:00:00:08');
  assert.equal(addressOf('signal path=/org/freedesktop/DBus; interface=x'), undefined);
});

/** A bluetoothctl that only pairs from a session, and only one of its two devices. */
const SESSION = `#!/bin/sh
[ "$*" = "--agent NoInputNoOutput" ] || exit 1
echo 'Agent registered'
while read -r command; do
  case $command in
    "pair AA"*) echo 'Pairing successful' ;;
    pair*) echo 'Failed to pair: org.bluez.Error.AuthenticationFailed' ;;
  esac
done
`;

test(
  'pairs from a session that can confirm it',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'retrostation-'));
    const { PATH } = process.env;
    process.env.PATH = dir + delimiter + PATH;
    t.after(async () => {
      process.env.PATH = PATH;
      await rm(dir, { recursive: true });
    });
    await writeFile(join(dir, 'bluetoothctl'), SESSION, { mode: 0o755 });
    assert.equal(await pairWith('AA:AA:AA:AA:AA:AA'), true);
    assert.equal(await pairWith('BB:BB:BB:BB:BB:BB'), false);
  },
);
