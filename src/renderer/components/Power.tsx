import type { PowerAction } from '../../shared.ts';
import { Choices, type Choice } from './Choices.tsx';

/** What can be done with a computer that only runs RetroStation. */
const POWER: (Choice & { action: PowerAction; doing: string })[] = [
  {
    text: 'Sleep',
    action: 'sleep',
    doing: 'Sleeping…',
    icon: 'M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z',
  },
  {
    text: 'Turn off',
    action: 'off',
    doing: 'Turning off…',
    icon: 'M12 3.5v8M7.2 6.5a7.5 7.5 0 1 0 9.6 0',
  },
  {
    text: 'Restart',
    action: 'restart',
    doing: 'Restarting…',
    icon: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4v5h-5',
  },
];

const UPDATE: MenuItem = {
  text: 'Update available',
  action: 'update',
  doing: 'Updating…',
  icon: 'M12 4v11m-5-4.5 5 5 5-5M5 20h14',
};

const SWITCH: MenuItem = {
  text: 'Switch player',
  action: 'players',
  doing: '',
  icon: 'M4 8.5h15M15.5 5 19 8.5 15.5 12M20 15.5H5M8.5 12 5 15.5 8.5 19',
};

const EDIT: MenuItem = {
  text: 'Edit profile',
  action: 'edit',
  doing: '',
  icon: 'm5 19 .9-3.9L16.4 4.6a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L8.9 18.1zM14.5 6.5l3 3',
};

/** The drawing of a cloud. */
export const CLOUD =
  'M7.2 18.5h9.9a4.2 4.2 0 0 0 .7-8.35 6 6 0 0 0-11.5 1.2 3.6 3.6 0 0 0 .9 7.15z';

const SYNC: MenuItem = {
  text: 'Cloud saves',
  action: 'sync',
  doing: '',
  icon: CLOUD,
};

const QUIT: MenuItem = {
  text: 'Quit RetroStation',
  action: 'quit',
  doing: '',
  icon: 'M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M4 12h11M11 8l4 4-4 4',
};

/** One line of the menu, and what is said while it is being done. */
export type MenuItem = Choice & {
  action: PowerAction | 'players' | 'edit' | 'quit' | 'update' | 'sync';
  doing: string;
};

/** What is in the menu of the player: updating, editing it, syncing its saves, changing to another one and leaving. */
export const menuOf = (canTurnOff: boolean, canUpdate: boolean, canSync: boolean): MenuItem[] => [
  ...(canUpdate ? [UPDATE] : []),
  EDIT,
  ...(canSync ? [SYNC] : []),
  SWITCH,
  ...offMenuOf(canTurnOff),
];

/** What is in the menu of the screen that asks who is playing: only leaving. */
export const offMenuOf = (canTurnOff: boolean): MenuItem[] => (canTurnOff ? POWER : [QUIT]);

interface PlayerMenuProps {
  /** The name of the player, or of what it does. */
  name: string;
  open: boolean;
  index: number;
  items: MenuItem[];
  /** Whether the system is updating itself, so it is better not to turn it off. */
  updating: boolean;
}

/** The menu that grows out of the picture of the player, which stays on top of it. */
export function PlayerMenu({ name, open, index, items, updating }: PlayerMenuProps) {
  return (
    <nav className={open ? 'open' : undefined} aria-hidden={!open}>
      <h3>{name}</h3>
      <Choices items={items} index={index} />
      {updating && <p>Installing updates. Wait before turning off.</p>}
    </nav>
  );
}

interface OffButtonProps {
  now: OffMenu;
  /** Whether the computer is turned off from here, instead of only closing RetroStation. */
  canTurnOff: boolean;
  updating: boolean;
  leaving: boolean;
}

/** What the focus is on over the question of who is playing, and the menu that turns off. */
export interface OffMenu {
  focused: 'off' | 'wifi' | null;
  open: boolean;
  index: number;
}

/** The button that turns off, with a menu that grows out of it. */
export function OffButton({ now, canTurnOff, updating, leaving }: OffButtonProps) {
  const name = canTurnOff ? 'Turn off' : 'Quit';
  return (
    <div className={leaving ? 'account leaving' : 'account'}>
      <div className={now.focused === 'off' ? 'player focused' : 'player'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3.5v8M7.2 6.5a7.5 7.5 0 1 0 9.6 0" />
        </svg>
        <p>{name}</p>
      </div>
      <PlayerMenu {...now} name={name} items={offMenuOf(canTurnOff)} updating={updating} />
    </div>
  );
}
