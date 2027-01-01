import type { States } from './states.ts';

/** What the pause menu needs from an emulator. */
export interface Remote {
  /** Whether it pauses by itself when something else has the keyboard, and saves while paused. */
  readonly pausesAlone: boolean;
  /** Starts listening. What it says about the game comes in the words of RetroArch. */
  open(heard: (status: string) => void): void;
  close(): void;
  /** Asks how the game is. */
  ask(): void;
  pause(): void;
  resume(): void;
  silence(): void;
  quit(): void;
  /** Goes back to the moment saved by the player. */
  load(states: States): Promise<void>;
  /** Saves the moment. True once it is on the disk. */
  save(states: States): Promise<boolean>;
  tapSelect(): Promise<void>;
  /** What only some can do with the game open. With the others, it opens again. */
  live: {
    restart(): Promise<void>;
    changeLines(): void;
    /** The steps that lead to a disc, to take while the game runs. */
    changeDisc(disc: number, discs: number): (() => Promise<void>)[];
  } | null;
}
