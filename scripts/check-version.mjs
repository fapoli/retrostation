import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { missingFor } from '../src/main/versions.ts';

const show = (commit, file) =>
  execFileSync('git', ['show', `${commit}:${file}`], { encoding: 'utf8', stdio: 'pipe' });
const versionOf = (commit) => JSON.parse(show(commit, 'package.json')).version;
const isNone = (commit) => /^0+$/.test(commit);

for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
  const [, commit, branch, published] = line.split(' ');
  if (branch !== 'refs/heads/main' || isNone(commit)) continue;
  let log = '';
  try {
    log = show(commit, 'CHANGELOG.md');
  } catch {
    console.error('There is no CHANGELOG.md.');
  }
  const missing = missingFor(
    versionOf(commit),
    isNone(published) ? null : versionOf(published),
    log,
  );
  if (!missing) continue;
  console.error(`Not pushed. ${missing}`);
  process.exitCode = 1;
}
