import { readFile, writeFile } from 'node:fs/promises';

const keyOf = (line: string): string => line.split('=')[0].trim();

/** Adds to the core options of the user the ones they don't have yet. */
export async function addOptions(from: string, to: string): Promise<void> {
  const ours = (await readFile(from, 'utf8')).split('\n').filter(Boolean);
  const theirs = await readFile(to, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const known = new Set(theirs.split('\n').map(keyOf));
  const added = ours.filter((line) => !known.has(keyOf(line)));
  if (added.length === 0) return;
  await writeFile(to, [theirs.trimEnd(), ...added, ''].filter((s, i) => s || i).join('\n'));
}
