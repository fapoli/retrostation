import type { Entry } from './launchbox.ts';

const ROMAN = ['', '', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];
const NUMBER = /^\d+$/;

/** The words that identify a name, with Roman numerals written as digits. */
const words = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== 'the' && word !== 'and')
    .map((word) => (ROMAN.includes(word) ? String(ROMAN.indexOf(word)) : word));

/** How alike two names are, from 0 to 1. Names with different numbers are different games. */
function similarity(a: string[], b: string[]): number {
  const [x, y] = [new Set(a), new Set(b)];
  const different = [...x.symmetricDifference(y)];
  if (different.some((word) => NUMBER.test(word))) return 0;
  return x.intersection(y).size / Math.max(x.size, y.size, 1);
}

const withoutBrackets = (name: string): string => name.replace(/\s*\([^)]*\)/g, '');
const withoutSubtitle = (name: string): string => withoutBrackets(name).split(': ')[0];

/** Finds the database entry for a game title on one platform. */
export class Catalogue {
  private exact = new Map<string, Entry>();
  private found = new Map<string, Entry | null>();
  private names: { words: string[]; entry: Entry }[] = [];

  /**
   * When two entries share a name, the one with more votes keeps it. A name also answers without
   * what it has in brackets, like the company, and then to its part before the subtitle, unless
   * another game has that name.
   */
  constructor(list: Entry[]) {
    const entries = list.toSorted((a, b) => b.votes - a.votes);
    for (const entry of entries) {
      const key = words(entry.title).join('');
      if (!this.exact.has(key)) this.exact.set(key, entry);
    }
    for (const entry of entries) {
      for (const name of [entry.title, ...entry.otherNames]) {
        const parts = words(name);
        this.names.push({ words: parts, entry });
        if (!this.exact.has(parts.join(''))) this.exact.set(parts.join(''), entry);
      }
    }
    for (const shorten of [withoutBrackets, withoutSubtitle]) {
      for (const entry of entries) {
        for (const name of [entry.title, ...entry.otherNames]) {
          const key = words(shorten(name)).join('');
          if (key && !this.exact.has(key)) this.exact.set(key, entry);
        }
      }
    }
  }

  find(title: string): Entry | null {
    let entry = this.found.get(title);
    if (entry === undefined) this.found.set(title, (entry = this.search(title)));
    return entry;
  }

  private search(title: string): Entry | null {
    const wanted = words(title);
    const exact = this.exact.get(wanted.join(''));
    if (exact) return exact;
    let best: Entry | null = null;
    let bestScore = 0.7;
    for (const { words: parts, entry } of this.names) {
      const score = similarity(wanted, parts);
      if (score > bestScore) [best, bestScore] = [entry, score];
    }
    return best;
  }
}
