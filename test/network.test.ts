import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressesIn, isPairing } from '../src/main/gamepads.ts';
import { isRefused, parse, reason, wifisOf } from '../src/main/network.ts';
import type { Network, Wifi } from '../src/shared.ts';
import {
  actOnWifi,
  ASK,
  listView,
  needsWifi,
  passwordView,
  type WifiView,
} from '../src/renderer/wifi.ts';

test('the networks of nmcli are read, one per name and the connected one first', () => {
  const lines = parse(
    ' :Home\\: 2:90:WPA2\n*:Mine:40:WPA2\n :Mine:70:WPA2\n :Open:10:\n ::99:WPA2\n',
  );
  const wifis = wifisOf(lines, new Set(['Mine']));
  assert.deepEqual(
    wifis.map(({ name, signal, locked, known, connected }) => [
      name,
      signal,
      locked,
      known,
      connected,
    ]),
    [
      ['Mine', 70, true, true, true],
      ['Home: 2', 90, true, false, false],
      ['Open', 10, false, false, false],
    ],
  );
});

test('a wrong password is told apart from other problems', () => {
  const wrong = 'Error: Connection activation failed: Secrets were required, but not provided.';
  assert.match(reason(wrong), /password/);
  assert.match(reason("Error: No network with SSID 'Home' found."), /reach/);
});

test('gamepads in pairing mode are paired, also when they were paired before', () => {
  const info =
    '\tIcon: input-gaming\n\tPaired: no\n\tConnected: no\n\tAdvertisingFlags:\n  05     .\n\tRSSI: 0xffffffc4 (-60)\n';
  assert.equal(isPairing(info), true);
  assert.equal(isPairing(info.replace('Paired: no', 'Paired: yes')), true);
  assert.equal(isPairing(info.replace('Connected: no', 'Connected: yes')), false);
  assert.equal(isPairing(info.replace('  05  ', '  04  ')), false);
  assert.equal(isPairing(info.replace(/\tRSSI.*\n/, '')), false);
  assert.equal(isPairing(info.replace('input-gaming', 'phone')), false);
  assert.deepEqual(addressesIn('Device 5C:BA:37:00:00:01 Xbox Wireless Controller\n'), [
    '5C:BA:37:00:00:01',
  ]);
});

test('every key of the password keyboards can be reached', () => {
  for (const keys of [0, 1, 2]) {
    const start = { ...passwordView('Home'), keys } as WifiView & { view: 'password' };
    const seen = new Map<number, WifiView>([[start.key, start]]);
    const left: WifiView[] = [start];
    while (left.length > 0) {
      const view = left.pop()!;
      for (const action of ['up', 'down', 'left', 'right'] as const) {
        const next = actOnWifi(view, action, []) as WifiView & { view: 'password' };
        if (seen.has(next.key)) continue;
        seen.set(next.key, next);
        left.push(next);
      }
    }
    assert.equal(seen.size, keys === 2 ? 36 : 39);
  }
});

test('going back from a network returns to it in the list', () => {
  const wifi = (name: string): Wifi => ({
    ...{ name, signal: 50, locked: true, known: false, connected: false },
  });
  const list = [wifi('One'), wifi('Two')];
  const asking = actOnWifi(listView(1), 'open', list) as WifiView;
  assert.equal(asking.view, 'password');
  assert.deepEqual(actOnWifi(asking, 'back', list), listView(1));
});

test('a password is refused when nmcli asks for it again', () => {
  const ask = "Passwords or encryption keys are required to access the wireless network 'Mine'.\n";
  assert.equal(isRefused(ask), false);
  assert.equal(isRefused(`${ask}Password: ${ask}`), true);
});

test('the first time, connecting is asked before the networks and can be left for later', () => {
  assert.equal(actOnWifi(ASK, 'back', [], true), ASK);
  assert.deepEqual(actOnWifi(ASK, 'open', [], true), listView());
  assert.deepEqual(actOnWifi(listView(), 'back', [], true), ASK);
  assert.deepEqual(actOnWifi(listView(), 'back', []), { leave: true });
  const later = actOnWifi(ASK, 'down', [], true) as WifiView;
  assert.deepEqual(actOnWifi(later, 'open', [], true), { leave: true });
});

test('the Wi-Fi is asked for only when there is one and nothing else is connecting', async () => {
  const none = { by: null, signal: 0, internet: false, connecting: false, hasWifi: true };
  const asks = (...states: (Network | null)[]): Promise<boolean> =>
    needsWifi(async () => (states.length > 1 ? states.shift()! : states[0]));
  assert.equal(await asks(none), true);
  assert.equal(await asks({ ...none, hasWifi: false }), false);
  assert.equal(await asks({ ...none, by: 'cable' }), false);
  assert.equal(await asks({ ...none, connecting: true }, { ...none, by: 'cable' }), false);
  assert.equal(await asks({ ...none, connecting: true }, none), true);
  assert.equal(await asks(null), false);
});
