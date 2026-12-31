import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Gamepads } from '../src/main/gamepads.ts';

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
