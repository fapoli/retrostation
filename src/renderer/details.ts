import { useSyncExternalStore } from 'react';
import type { Details, Game } from '../shared.ts';

const details = new Map<string, Details | null>();
const listeners = new Map<string, Set<() => void>>();

/** Keeps what is known about a game, redrawing only what shows that game. */
export function setDetails(path: string, value: Details | null): void {
  details.set(path, value);
  listeners.get(path)?.forEach((listener) => listener());
}

export const getDetails = (path: string): Details | null => details.get(path) ?? null;

export function useDetails(game: Game | null): Details | null {
  const path = game?.path ?? '';
  return useSyncExternalStore(
    (listener) => {
      const set = listeners.get(path) ?? new Set();
      listeners.set(path, set.add(listener));
      return () => set.delete(listener);
    },
    () => getDetails(path),
  );
}
