import type { Store } from './store.ts';

const SETTING = 'picture';

/** How the picture of a console is. */
interface Choice {
  lines: boolean;
  high: boolean;
}

/** How the player wants the picture of each console. */
export class Pictures {
  private readonly store: Pick<Store, 'setting' | 'saveSetting'>;
  private readonly defaults: Choice;

  constructor(store: Pick<Store, 'setting' | 'saveSetting'>, lines: boolean) {
    this.store = store;
    this.defaults = { lines, high: false };
  }

  private all(): Record<string, Partial<Choice>> {
    return JSON.parse(this.store.setting(SETTING) ?? '{}') as Record<string, Partial<Choice>>;
  }

  of(system: string): Choice {
    return { ...this.defaults, ...this.all()[system] };
  }

  change(system: string, change: Partial<Choice>): void {
    const all = this.all();
    all[system] = { ...all[system], ...change };
    this.store.saveSetting(SETTING, JSON.stringify(all));
  }
}
