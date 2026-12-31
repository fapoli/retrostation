import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PauseChoice, PausedGame } from '../shared.ts';
import { ago } from './ago.ts';
import { Choices, type Choice } from './components/Choices.tsx';
import { moveChoice } from './nav.ts';
import { released, tick, stopRumble, useInput, type Step } from './input.ts';
import { useMissingGamepad, useWaking } from './gamepad.ts';
import { Fade } from './components/Fade.tsx';
import { GamepadScreen } from './components/GamepadScreen.tsx';
import { Waking } from './components/Waking.tsx';
import { useRest } from './rest.ts';
import { play } from './sound.ts';

const api = window.retrostation;

interface Item extends Choice {
  choice: PauseChoice | 'discs';
}

/** The drawing of each choice, as SVG paths in a box of 24. */
const ICONS = {
  continue: 'M8 5.5v13l10.5-6.5z',
  save: 'M12 4v10m-4-4 4 4 4-4M5 19h14',
  load: 'M12 14V4m-4 4 4-4 4 4M5 19h14',
  disc: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  restart: 'M18.5 9A7.5 7.5 0 1 0 19.5 13M19 4.5V9h-4.5',
  exit: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9',
};

function choicesOf({ savedAt, discs }: PausedGame): Item[] {
  return [
    { text: 'Continue', icon: ICONS.continue, choice: 'continue' },
    { text: 'Save Snapshot', icon: ICONS.save, choice: 'save' },
    ...(savedAt === null
      ? []
      : [
          {
            text: 'Load Snapshot',
            icon: ICONS.load,
            choice: 'load' as const,
            note: ago(savedAt, Date.now()),
          },
        ]),
    ...(discs > 1
      ? [
          {
            text: 'Change disc',
            icon: ICONS.disc,
            choice: 'discs' as const,
            note: `${discs} discs`,
          },
        ]
      : []),
    { text: 'Restart', icon: ICONS.restart, choice: 'restart' },
    { text: 'Exit', icon: ICONS.exit, choice: 'exit' },
  ];
}

const discsOf = ({ discs }: PausedGame): Item[] =>
  Array.from({ length: discs }, (_, i) => ({
    text: `Disc ${i + 1}`,
    icon: ICONS.disc,
    choice: i,
  }));

interface Menu {
  game: PausedGame;
  items: Item[];
  index: number;
}

/** How long the menu takes to leave, in milliseconds. */
const LEAVE = 420;

/** The menu shown over a paused game, in a window of its own. */
function Pause() {
  const [menu, setMenu] = useState<Menu | null>(null);
  const current = useRef<Menu | null>(null);
  /** Whether the game is closing, which is covered until it is gone. */
  const [exiting, setExiting] = useState(false);
  const update = (next: Menu | null): void => {
    current.current = next;
    setMenu(next);
  };

  useEffect(() => {
    api.onPaused((game) => {
      if (game) play('open');
      setExiting(false);
      update(game && { game, items: choicesOf(game), index: 0 });
    });
    api.onKey((key, down) => {
      const type = down ? 'keydown' : 'keyup';
      window.dispatchEvent(new KeyboardEvent(type, { key, code: key }));
    });
  }, []);

  const choose = (choice: PauseChoice): void => {
    play('back');
    setExiting(choice === 'exit');
    update(null);
    const gone = new Promise((resolve) => setTimeout(resolve, LEAVE));
    void Promise.all([released(), gone]).then(() => api.choose(choice));
  };

  const [darkness, touch] = useRest(menu !== null, console.error);

  const onStep = ({ action, repeated, double }: Step): void => {
    if (double) return;
    const now = current.current;
    if (!now || touch()) return;
    const { game, items, index } = now;
    if (action === 'open') {
      const { choice } = items[index];
      if (choice !== 'discs') return choose(choice);
      play('open');
      return update({ game, items: discsOf(game), index: 0 });
    }
    if (action === 'home') return choose('continue');
    if (action === 'back') {
      if (items[0].choice === 'continue') return choose('continue');
      play('back');
      const main = choicesOf(game);
      return update({ game, items: main, index: main.findIndex((i) => i.choice === 'discs') });
    }
    if (action !== 'up' && action !== 'down') return;
    const next = moveChoice(index, action, items.length);
    if (next === index) return;
    tick('row', repeated);
    update({ ...now, index: next });
  };
  const open = menu !== null;
  const waking = useWaking();
  const asking = useMissingGamepad(open && !waking);
  useInput(onStep, !open || asking, null, true);
  useEffect(() => {
    if (open) stopRumble();
  }, [open]);

  return (
    <>
      <Fade id={menu && 'menu'} value={menu}>
        {(now, leaving) => (
          <div id="pause" role="dialog" className={leaving ? 'leaving' : undefined}>
            <h1>
              {now!.game.logo ? (
                <img src={now!.game.logo} alt={now!.game.title} />
              ) : (
                now!.game.title
              )}
            </h1>
            <div className="lists">
              <Fade id={now!.items[0].choice === 'continue' ? 'main' : 'discs'} value={now!}>
                {({ items, index }, old) => (
                  <div className={old ? 'list leaving' : 'list'}>
                    <Choices items={items} index={index} />
                  </div>
                )}
              </Fade>
            </div>
          </div>
        )}
      </Fade>
      {exiting && <div id="exit" />}
      <GamepadScreen asking={asking} />
      <Waking waking={waking && open} />
      <div id="dim" className={darkness} />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Pause />);
