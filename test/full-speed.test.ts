import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const SCRIPT = join(import.meta.dirname, '../scripts/startup/full-speed.sh');
const windows = process.platform === 'win32';

test('runs at full speed, and then as before', { skip: windows }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'retrostation-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { ...process.env, CPUS: dir, BEFORE: join(dir, 'before') };
  const run = (what: string): unknown => execFileSync('bash', [SCRIPT, what], { env });
  const governor = (cpu: string): string => join(dir, cpu, 'cpufreq/scaling_governor');
  const now = (): string[] =>
    ['cpu0', 'cpu1', 'cpu10'].map((cpu) => readFileSync(governor(cpu), 'utf8').trim());
  const add = (cpu: string, current: string, available: string): void => {
    mkdirSync(join(dir, cpu, 'cpufreq'), { recursive: true });
    writeFileSync(governor(cpu), `${current}\n`);
    writeFileSync(join(dir, cpu, 'cpufreq/scaling_available_governors'), `${available}\n`);
  };
  run('on');
  run('off');
  add('cpu0', 'powersave', 'performance powersave');
  add('cpu1', 'schedutil', 'schedutil performance');
  add('cpu10', 'ondemand', 'ondemand');
  run('on');
  run('on');
  assert.deepEqual(now(), ['performance', 'performance', 'ondemand']);
  run('off');
  assert.deepEqual(now(), ['powersave', 'schedutil', 'ondemand']);
  assert.equal(existsSync(env.BEFORE), false);
});
