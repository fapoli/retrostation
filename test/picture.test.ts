import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pictures } from '../src/main/picture.ts';

test('each console keeps its own picture', () => {
  const settings = new Map<string, string>();
  const store = {
    setting: (key: string) => settings.get(key) ?? null,
    saveSetting: (key: string, value: string) => void settings.set(key, value),
  };
  const pictures = new Pictures(store, true);
  assert.equal(pictures.of('gamecube').lines, true);
  pictures.change('gamecube', { lines: false });
  pictures.change('gamecube', { high: true });
  assert.deepEqual(pictures.of('gamecube'), { lines: false, high: true });
  assert.equal(pictures.of('wii').high, false);
  assert.equal(pictures.of('gamecube').lines, false);
  assert.equal(pictures.of('snes').lines, true);
  assert.equal(new Pictures(store, true).of('gamecube').lines, false);
  assert.equal(new Pictures(store, false).of('snes').lines, false);
});
