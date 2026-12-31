/** How many times in a row RetroArch has to answer that it has no game. */
const EMPTY = 5;

/** Notices when RetroArch could not open a game, as it stays open without one. */
export class Opening {
  private empty = 0;

  /** Whether the game ever started. */
  started = false;

  /** Takes what RetroArch answers about the game. */
  hear(status: string): void {
    if (/^GET_STATUS (PLAYING|PAUSED)/.test(status)) this.started = true;
    this.empty = status.startsWith('GET_STATUS CONTENTLESS') ? this.empty + 1 : 0;
  }

  get failed(): boolean {
    return !this.started && this.empty >= EMPTY;
  }
}
