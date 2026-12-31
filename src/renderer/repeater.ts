import type { Move } from './nav.ts';

export type Action = Move | 'open' | 'back' | 'rescan' | 'mute' | 'search' | 'delete' | 'home';

const REPEATS = new Set<Action>(['up', 'down', 'left', 'right', 'pageLeft', 'pageRight', 'delete']);
const FIRST_REPEAT = 330;

/** Time after letting go of a button when pressing it again doesn't count, in milliseconds. */
const DOUBLE = 250;
/** The same for the ones that are meant to be pressed quickly. */
const DOUBLE_MOVE = 60;

/** Time between repeats after holding for a while, in milliseconds. */
function interval(action: Action, held: number): number {
  if (action === 'pageLeft' || action === 'pageRight') return 240;
  if (held < 1600) return 140;
  return held < 3500 ? 115 : 95;
}

/** Turns what is being held into steps at a steady pace. Only the newest press repeats. */
export class Repeater {
  private held = new Map<Action, { since: number; next: number }>();
  private released = new Map<Action, number>();

  /** Reports a press. Returns whether it is new or a double press, or null if it was already down. */
  press(action: Action, now: number): 'new' | 'double' | null {
    if (this.held.has(action)) return null;
    this.held.set(action, { since: now, next: now + FIRST_REPEAT });
    const wait = REPEATS.has(action) ? DOUBLE_MOVE : DOUBLE;
    return now - (this.released.get(action) ?? -Infinity) >= wait ? 'new' : 'double';
  }

  release(action: Action, now: number): void {
    if (this.held.has(action)) this.released.set(action, now);
    this.held.delete(action);
  }

  clear(): void {
    this.held.clear();
  }

  /** The action to repeat now, if any. */
  tick(now: number): Action | null {
    const [action, state] = [...this.held].at(-1) ?? [];
    if (!action || !state || !REPEATS.has(action) || now < state.next) return null;
    state.next = now + interval(action, now - state.since);
    return action;
  }
}
