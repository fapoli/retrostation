import { readFile, writeFile } from 'node:fs/promises';

const keyOf = (line: string): string => line.split('=')[0].trim();

/** Puts our core options in the file of the emulators, in place of the ones that they wrote. */
export async function applyOptions(from: string, to: string): Promise<void> {
  await setOptions((await readFile(from, 'utf8')).split('\n').filter(Boolean), to);
}

/** Puts some core options in the file of the emulators. */
export async function setOptions(ours: string[], to: string): Promise<void> {
  const before = await readFile(to, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const left = new Map(ours.map((line) => [keyOf(line), line]));
  const lines = before.split('\n').filter(Boolean);
  const kept = lines.map((line) => {
    const mine = left.get(keyOf(line));
    left.delete(keyOf(line));
    return mine ?? line;
  });
  const after = [...kept, ...left.values(), ''].join('\n');
  if (after !== before) await writeFile(to, after);
}
