import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Headphones, volumeIn } from '../src/main/headphones.ts';

test('the volume is the usual one until it is changed', () => {
  assert.equal(volumeIn(''), 50);
  assert.equal(volumeIn('nothing'), 50);
  assert.equal(volumeIn('0\n'), 0);
  assert.equal(volumeIn('35\n'), 35);
  assert.equal(volumeIn('900'), 100);
});

test('the headphones get the last volume, which is remembered', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'headphones-'));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true });
  });
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts/sound.py'), 'print("headphones 30")\n');
  writeFileSync(join(dir, 'wpctl'), `#!/bin/sh\necho "$@" >> "${dir}/calls"\n`);
  chmodSync(join(dir, 'wpctl'), 0o755);
  process.env.PATH = `${dir}:${path}`;

  const headphones = new Headphones(dir, dir);
  assert.equal(await headphones.volume(), 50);
  await Promise.all([55, 60, 65].map((volume) => headphones.change(volume)));
  assert.equal(readFileSync(join(dir, 'calls'), 'utf8'), 'set-volume 30 0.65\n');
  assert.equal(await new Headphones(dir, dir).volume(), 65);

  writeFileSync(join(dir, 'scripts/sound.py'), 'print("tv 10")\n');
  assert.equal(await headphones.volume(), null);
});
