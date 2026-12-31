import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const SCRIPT = join(import.meta.dirname, '../scripts/startup/system-update.sh');
const temporary = mkdtempSync(join(tmpdir(), 'retrostation-'));
after(() => rmSync(temporary, { recursive: true }));

/** Looks for updates with some packages pending. Returns whether they are offered and downloaded. */
function look(pending: string[], { driver = true, restart = false } = {}) {
  const dir = mkdtempSync(join(temporary, 'case-'));
  const program = (name: string, text: string): void =>
    writeFileSync(join(dir, name), `#!/bin/bash\n${text}\n`, { mode: 0o755 });
  const log = join(dir, 'log');
  const list = pending.map((name) => `Inst ${name} [1] (2 Ubuntu)`).join('\n');
  program('apt-get', `echo "$*" >>'${log}'\n[[ "$*" == *" -s" ]] && echo '${list}'\nexit 0`);
  program('dpkg', 'exit 0');
  program('dpkg-query', driver ? 'echo "ii "' : 'exit 1');
  const [READY, RESTART] = [join(dir, 'ready'), join(dir, 'restart')];
  if (restart) writeFileSync(RESTART, '');
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, READY, RESTART };
  execFileSync('bash', [SCRIPT, 'look'], { env, stdio: 'pipe' });
  const downloaded = readFileSync(log, 'utf8').includes('--download-only');
  return { offered: existsSync(READY), downloaded };
}

const YES = { offered: true, downloaded: true };
const NO = { offered: false, downloaded: false };
const windows = process.platform === 'win32';

test('only offers the updates of the system that need a restart', { skip: windows }, () => {
  assert.deepEqual(look([]), NO);
  assert.deepEqual(look(['tmux', 'gpg']), NO);
  assert.deepEqual(look(['tmux', 'libnvidia-gl-580', 'nvidia-driver-580']), YES);
  assert.deepEqual(look(['systemd'], { restart: true }), YES);
});

test('waits for the graphics driver of a new system core', { skip: windows }, () => {
  const core = ['linux-image-7.0.0-60-generic', 'linux-generic'];
  assert.deepEqual(look(core), NO);
  assert.deepEqual(look([...core, 'linux-modules-nvidia-580-7.0.0-56-generic']), NO);
  assert.deepEqual(look([...core, 'linux-modules-nvidia-580-7.0.0-60-generic']), YES);
  assert.deepEqual(look(core, { driver: false }), YES);
});
