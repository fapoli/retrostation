import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const ASK = `
import json, sys
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import sound
things, usb = json.loads(sys.argv[2])
sound.SYSTEM = usb or sound.SYSTEM
print(json.dumps([sound.choose(things), sound.is_gamepad(things[0]) if usb else None]))
`;

function ask(things: object[], usb = ''): [[string, { id: number }, { id: number }], boolean] {
  const input = JSON.stringify([things, usb]);
  const args = ['-c', ASK, resolve('scripts'), input];
  return JSON.parse(execFileSync('python3', args, { encoding: 'utf8' }));
}

const output = (id: number, name: string, device?: number): object => ({
  id,
  info: { props: { 'media.class': 'Audio/Sink', 'node.name': name, 'device.id': device } },
});
const socket = (type: string, available: string, profile: number): object => ({
  direction: 'Output',
  available,
  profiles: [profile],
  info: [1, 'port.type', type],
});
const card = (id: number, props: object, sockets: object[] = [], profile = 1): object => ({
  id,
  info: {
    props: { 'media.class': 'Audio/Device', ...props },
    params: {
      EnumRoute: sockets,
      Profile: [{ index: profile }],
      EnumProfile: [
        { index: 1, priority: 10 },
        { index: 2, priority: 5 },
      ],
    },
  },
});

const TV = output(10, 'alsa_output.pci.hdmi-stereo', 1);

test('the sound goes to the TV when there are no headphones', () => {
  const speakers = output(20, 'alsa_output.pci.analog-stereo', 2);
  const laptop = card(2, {}, [socket('headphones', 'no', 1), socket('speaker', 'unknown', 1)]);
  const [[kind, , chosen]] = ask([card(1, {}), TV, laptop, speakers]);
  assert.deepEqual([kind, chosen.id], ['tv', 10]);
});

test('the sound goes to the headphones, with a cable or over USB', () => {
  const wired = card(2, {}, [socket('headphones', 'yes', 1)]);
  const [[first, , one]] = ask([TV, wired, output(20, 'alsa_output.pci.analog-stereo', 2)]);
  assert.deepEqual([first, one.id], ['headphones', 20]);
  const usb = card(3, { 'device.bus': 'usb' });
  const [[second, , two]] = ask([TV, usb, output(30, 'alsa_output.usb.analog-stereo', 3)]);
  assert.deepEqual([second, two.id], ['headphones', 30]);
});

test('a microphone or a camera does not take the sound', () => {
  const [[kind]] = ask([TV, card(3, { 'device.bus': 'usb' })]);
  assert.equal(kind, 'tv');
});

test('headphones on the same card as the TV are found while it is used for the TV', () => {
  const shared = card(1, {}, [socket('hdmi', 'yes', 1), socket('headphones', 'yes', 2)]);
  const [[kind, device, chosen]] = ask([shared, TV]);
  assert.deepEqual([kind, device.id, chosen], ['headphones', 1, null]);
});

test('a gamepad with a cable is not taken for headphones', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usb-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const usb = join(dir, '1-2');
  mkdirSync(join(usb, '1-2:1.0/sound/card1'), { recursive: true });
  const path = '/1-2/1-2:1.0/sound/card1';
  const things = [card(3, { 'device.bus': 'usb', 'device.sysfs.path': path })];
  assert.equal(ask(things, dir)[1], false);
  mkdirSync(join(usb, '1-2:1.3/input/input7/js0'), { recursive: true });
  assert.equal(ask(things, dir)[1], true);
});
