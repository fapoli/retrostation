const URGENT = 6;
const BACKGROUND = 2;

/** Gets things one after another: first the urgent ones, and all the others in the background. */
export class Downloads {
  private get: (path: string) => Promise<void>;
  private retry: number;
  private urgent: string[] = [];
  private others: string[] = [];
  private running = { urgent: 0, background: 0 };
  private paused = false;

  /** After a failure, the background waits for some milliseconds before it goes on. */
  constructor(get: (path: string) => Promise<void>, retry = 30_000) {
    this.get = get;
    this.retry = retry;
  }

  /** Replaces what is urgent, first things first. */
  setUrgent(paths: string[]): void {
    this.urgent = [...paths];
    while (this.urgent.length > 0 && this.running.urgent < URGENT) void this.runUrgent();
  }

  /** Replaces what to get when nothing is urgent. */
  setOthers(paths: string[]): void {
    this.others = [...paths];
    this.startBackground();
  }

  /** Leaves the background for later, until resume. */
  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    this.startBackground();
  }

  private startBackground(): void {
    while (!this.paused && this.others.length > 0 && this.running.background < BACKGROUND)
      void this.runBackground();
  }

  private async runUrgent(): Promise<void> {
    this.running.urgent++;
    for (let path; (path = this.urgent.shift()) !== undefined;) {
      await this.get(path).catch((error) => console.error(`No pictures for ${path}:`, error));
    }
    this.running.urgent--;
  }

  private async runBackground(): Promise<void> {
    this.running.background++;
    while (!this.paused && this.others.length > 0) {
      if (this.running.urgent > 0) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(200, this.retry)));
        continue;
      }
      const path = this.others.shift()!;
      try {
        await this.get(path);
      } catch {
        this.others.push(path);
        await new Promise((resolve) => setTimeout(resolve, this.retry));
      }
    }
    this.running.background--;
  }
}
