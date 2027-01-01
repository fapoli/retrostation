/** What the game database knows about a game. */
export interface Details {
  summary: string;
  /** Who published it, or who made it when that is not known. */
  publisher: string;
  year: number | null;
  genres: string[];
  /** Community rating, out of 5. */
  rating: number | null;
  votes: number;
  /** File URL of the landscape picture used for the tile and the banner. */
  art: string | null;
  /** How far down the banner frames it, in percent. None for the usual. */
  artHeight?: number;
  /** File URL of the game's logo on a transparent background. */
  logo: string | null;
}

export interface Game {
  path: string;
  system: string;
  title: string;
  /** What the game is called elsewhere. */
  otherNames: string[];
  /** Where it was sold, only when the same game is there from another region too. */
  region: string;
  lastPlayed: number | null;
  details: Details | null;
}

/** A console. The logo is a file name in assets/consoles. */
export interface System {
  id: string;
  name: string;
  logo: string;
}

export interface Library {
  /** The folder where games go. */
  romsDir: string;
  /** Whether the computer is only for RetroStation, so it is turned off from here. */
  canTurnOff: boolean;
  systems: System[];
  games: Game[];
}

/** How the gamepad of the computer is. */
export interface GamepadState {
  /** Whether there is one connected, or null when only the page can tell. */
  connected: boolean | null;
  /** Whether it was turned off a moment ago, which is known before it stops being connected. */
  silent: boolean;
  /** Whether one was paired before, so it only has to be turned on. */
  known: boolean;
  /** The name of the one that is being paired. */
  pairing: string | null;
}

/** What the pause menu shows about the game under it. */
export interface PausedGame {
  title: string;
  /** File URL of its logo. */
  logo: string | null;
  /** File URL of its picture, and how far down it is centered, from 0 to 100. */
  art: string | null;
  artHeight?: number;
  /** When the moment that can be loaded was saved, if there is one. */
  savedAt: number | null;
  /** How many discs it has. */
  discs: number;
  picture: Picture;
}

/** What a player can choose about the picture of a console. Null is what it doesn't offer. */
export interface Picture {
  /** Whether it has the lines and the glow of an old TV. */
  lines: boolean | null;
  /** Whether it is drawn at a higher resolution than the original. */
  high: boolean | null;
}

/** How saving the moment of a game goes. */
export type Saving = 'saving' | 'saved' | 'failed';

/** A choice in the pause menu. A number is the disc to put in, counting from 0. */
export type PauseChoice =
  'continue' | 'save' | 'load' | 'restart' | 'exit' | 'lines' | 'high' | number;

/** Someone who plays here, with their own saved games. */
export interface Player {
  id: string;
  name: string;
  /** The id of an avatar. */
  avatar: string;
}

/** A face to choose. The picture is a file URL, once downloaded. */
export interface Avatar {
  id: string;
  name: string;
  /** What goes behind it. */
  color: string;
  picture: string | null;
}

/** How the computer is connected. */
export interface Network {
  by: 'cable' | 'wifi' | null;
  /** How strong the Wi-Fi is, up to 100. */
  signal: number;
  internet: boolean;
  /** Whether it is still connecting. */
  connecting: boolean;
  /** Whether the computer has Wi-Fi. */
  hasWifi: boolean;
}

/** A Wi-Fi network in reach. */
export interface Wifi {
  name: string;
  /** How strong it is, up to 100. */
  signal: number;
  /** Whether it has a password. */
  locked: boolean;
  /** Whether the computer remembers it. */
  known: boolean;
  connected: boolean;
}

/** How the saves of a player are kept in Google Drive. */
export interface Sync {
  connected: boolean;
  /** Whether saves are going up or coming down now. */
  syncing: boolean;
  /** Why the code that was shown didn't connect. */
  problem?: string;
}

/** A game whose saves are in Google Drive. */
export interface SyncedGame {
  /** What tells it apart from the others. */
  id: string;
  title: string;
  /** The name of its console, or nothing when it is not known. */
  console: string;
  /** When its save was made. */
  at: number;
  /** Whether this console has another save, because it was also played on another one. */
  apart: boolean;
}

/** What to type on a phone to connect to Google Drive, and where. */
export interface SyncCode {
  code: string;
  address: string;
}

/** What can be done with a computer that only runs RetroStation. */
export type PowerAction = 'sleep' | 'off' | 'restart';

/** How long without touching anything until something happens, in milliseconds. */
export interface Rest {
  dim: number;
  sleep: number;
}

export interface Api {
  scan(): Promise<Library>;
  players(): Promise<Player[]>;
  avatars(): Promise<Avatar[]>;
  addPlayer(name: string, avatar: string): Promise<Player>;
  /** Changes the name and the avatar of a player. */
  savePlayer(player: Player): Promise<void>;
  /** Deletes a player and their saved games. */
  removePlayer(id: string): Promise<void>;
  /** Uses the saved games of a player from now on. Returns when they last played each game. */
  choosePlayer(id: string): Promise<Record<string, number>>;
  /** Called when there are new pictures of avatars. */
  onAvatars(listener: () => void): void;
  /** Closes RetroStation. */
  quit(): void;
  /** Asks for the pictures of these games, most urgent first. Replaces the previous request. */
  wantArt(paths: string[]): void;
  /** Gets the emulator a game needs. Returns what went wrong, if anything. */
  prepare(path: string): Promise<string | null>;
  /** Runs the game and resolves when the emulator closes. */
  launch(path: string): Promise<{ error: string | null; lastPlayed: number | null }>;
  /** Waits until the sound can be heard, on a computer that only runs RetroStation. */
  soundReady(): Promise<void>;
  /** Takes away the spinner that covers RetroStation while the computer starts. */
  announceIntro(): void;
  /** Puts the computer to sleep, turns it off or restarts it. Returns what went wrong, if anything. */
  power(action: PowerAction): Promise<string | null>;
  /** Changes to the new version, for the next time it opens. Returns what went wrong, if anything. */
  installUpdate(): Promise<string | null>;
  /** Opens the new version, or restarts the computer if the system changed too. */
  finishUpdate(): Promise<void>;
  /** Called when there is something to update. */
  onUpdate(listener: () => void): void;
  /** How the computer is connected, or null when that is not managed from here. */
  network(): Promise<Network | null>;
  /** How loud the headphones are, from 0 to 100, or null when there are none. */
  headphones(): Promise<number | null>;
  setHeadphones(volume: number): void;
  wifis(): Promise<Wifi[]>;
  /** Connects to a network, with a password if it needs one. Returns what went wrong, if anything. */
  joinWifi(name: string, password: string | null): Promise<string | null>;
  forgetWifi(name: string): Promise<void>;
  /** How the saves of the player are synced, or null when they can't be. */
  sync(): Promise<Sync | null>;
  /**
   * Asks for a code to connect to Google Drive, and waits for it to be accepted.
   * Returns what went wrong when there is no code.
   */
  connectSync(): Promise<SyncCode | string>;
  /** Stops waiting for the code to be accepted. */
  cancelSync(): void;
  disconnectSync(): Promise<void>;
  /** Called when the way the saves are synced changes. */
  onSync(listener: (sync: Sync) => void): void;
  /** The games of the player with saves in Google Drive, the last ones first. */
  syncedGames(): Promise<SyncedGame[]>;
  /** The players with their saves in Google Drive. */
  syncedPlayers(): Promise<string[]>;
  /**
   * Syncs a game now. When this console has another save, the one in Google Drive replaces it.
   * Returns what went wrong, if anything.
   */
  syncGame(id: string): Promise<string | null>;
  /** Deletes the cloud save of a game, not the one here. Returns what went wrong, if anything. */
  deleteCloudSave(id: string): Promise<string | null>;
  /** How the gamepad is. While there is none, it looks for one in pairing mode and pairs it. */
  gamepad(): Promise<GamepadState>;
  /** Makes the gamepad in use rumble for some milliseconds. False if it can't be done from here. */
  tick(duration: number): Promise<boolean>;
  /** When to dim the picture and to sleep. */
  rest(): Promise<Rest>;
  /** Whether nothing is being installed or downloaded. */
  canSleep(): Promise<boolean>;
  /** Called when the computer wakes up. */
  onAwake(listener: () => void): void;
  /** Called when the game under the pause menu is paused, and with null when it continues. */
  onPaused(listener: (game: PausedGame | null) => void): void;
  /** Called with how saving the moment goes, and with null to stop showing it. */
  onSaving(listener: (saving: Saving | null) => void): void;
  /** Called with the keys pressed over a paused game. */
  onKey(listener: (key: string, down: boolean) => void): void;
  /** Presses Select in the game, on the systems where the gamepad's own doesn't reach it. */
  tapSelect(): void;
  /** Does what was chosen in the pause menu. */
  choose(choice: PauseChoice): void;
  onDetails(listener: (path: string, details: Details) => void): void;
  /** Called when the list of games changed and has to be read again. */
  onChanged(listener: () => void): void;
  /** Called with what is being downloaded and how much of it is done, up to 100. */
  onProgress(listener: (what: string, percent: number) => void): void;
  /** Called when a network cable is plugged in or out, or the address of the computer changes. */
  onNetwork(listener: () => void): void;
  /** Called with the volume of the headphones when it changes, or null when they are unplugged. */
  onHeadphones(listener: (volume: number | null) => void): void;
  /** Called when the system starts or finishes updating itself. */
  onUpdating(listener: (updating: boolean) => void): void;
  /** A message to show. It stays until the next one when sticky; an empty one clears it. */
  onNotice(listener: (text: string, sticky: boolean) => void): void;
}

/** The community rating, pulled towards the average when few people voted. */
export const score = (details: Pick<Details, 'rating' | 'votes'> | null): number =>
  details ? ((details.rating ?? 0) * details.votes + 3 * 20) / (details.votes + 20) : 0;
