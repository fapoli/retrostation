import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PauseChoice, PausedGame, Picture } from '../shared.ts';
import { ago } from './ago.ts';
import { Clock } from './components/Clock.tsx';
import { Headphones } from './components/Headphones.tsx';
import { Choices, type Choice } from './components/Choices.tsx';
import { useHeadphones } from './headphones.ts';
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
  choice: PauseChoice | 'discs' | 'picture';
}

/** The drawing of each choice, as SVG paths in a box of 24. */
const ICONS = {
  continue: 'M8 5.5v13l10.5-6.5z',
  save: 'M12 4v10m-4-4 4 4 4-4M5 19h14',
  load: 'M12 14V4m-4 4 4-4 4 4M5 19h14',
  disc: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  picture: 'M4 6h16v11H4zM9 20.5h6',
  high: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  lines: 'M4 6h16v11H4zM7 9.5h10M7 13.5h10M9 20.5h6',
  restart: 'M18.5 9A7.5 7.5 0 1 0 19.5 13M19 4.5V9h-4.5',
  exit: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9',
};

function choicesOf({ savedAt, discs, picture }: PausedGame): Item[] {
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
    ...(pictureOf(picture).length > 0
      ? [{ text: 'Picture', icon: ICONS.picture, choice: 'picture' as const }]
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

/** What can be chosen about the picture. */
const pictureOf = ({ lines, high }: Picture): Item[] => [
  ...onOff('TV lines', 'lines', lines),
  ...onOff('High resolution', 'high', high),
];

/** A choice that is on or off, unless it isn't offered. */
const onOff = (text: string, choice: 'lines' | 'high', on: boolean | null): Item[] =>
  on === null ? [] : [{ text, icon: ICONS[choice], choice, note: on ? 'On' : 'Off' }];

/** The lists that open from the main one. */
const LISTS = { discs: discsOf, picture: ({ picture }: PausedGame) => pictureOf(picture) };

interface Menu {
  game: PausedGame;
  list: 'main' | keyof typeof LISTS;
  items: Item[];
  index: number;
}

/** The height of a list, which the shorter ones keep so that the logo doesn't move. */
const heightOf = (rows: number): string => `${rows * 7.3 + 0.5}vh`;

/** How long the menu takes to leave, in milliseconds. */
const LEAVE = 420;

/** The menu shown over a paused game, in a window of its own. */
function Pause() {
  const [menu, setMenu] = useState<Menu | null>(null);
  const current = useRef<Menu | null>(null);
  /** Whether the game is closing, which is covered until it is gone. */
  const [exiting, setExiting] = useState(false);
  const { volume, open: tuning, setOpen: setTuning, tune } = useHeadphones();
  /** Whether the focus is on the headphones, above the choices. */
  const [above, setAbove] = useState(false);
  if (volume === null && above) setAbove(false);
  const update = (next: Menu | null): void => {
    current.current = next;
    setMenu(next);
  };

  useEffect(() => {
    api.onPaused((game) => {
      if (game) play('open');
      setExiting(false);
      setAbove(false);
      setTuning(false);
      update(game && { game, list: 'main', items: choicesOf(game), index: 0 });
    });
    api.onKey((key, down) => {
      const type = down ? 'keydown' : 'keyup';
      window.dispatchEvent(new KeyboardEvent(type, { key, code: key }));
    });
  }, [setTuning]);

  const choose = (choice: PauseChoice): void => {
    play('back');
    setExiting(choice === 'exit' || choice === 'high');
    update(null);
    const gone = new Promise((resolve) => setTimeout(resolve, LEAVE));
    void Promise.all([released(), gone]).then(() => api.choose(choice));
  };

  const [darkness, touch] = useRest(menu !== null, console.error);

  const onStep = ({ action, repeated, double }: Step): void => {
    if (double) return;
    const now = current.current;
    if (!now || touch()) return;
    const { game, list, items, index } = now;
    if (tuning && action !== 'home') return tune(action, repeated);
    if (above && action !== 'home') {
      if (action === 'open') {
        play('open');
        return setTuning(true);
      }
      if (action !== 'down' && action !== 'back') return;
      if (action === 'back') play('back');
      else tick('row');
      return setAbove(false);
    }
    if (action === 'open') {
      const { choice } = items[index];
      if (choice === 'lines') {
        play('open');
        api.choose(choice);
        const changed = { ...game, picture: { ...game.picture, lines: !game.picture.lines } };
        return update({ ...now, game: changed, items: pictureOf(changed.picture) });
      }
      if (choice !== 'discs' && choice !== 'picture') return choose(choice);
      play('open');
      return update({ game, list: choice, items: LISTS[choice](game), index: 0 });
    }
    if (action === 'home') return choose('continue');
    if (action === 'back') {
      if (list === 'main') return choose('continue');
      play('back');
      const main = choicesOf(game);
      return update({
        game,
        list: 'main',
        items: main,
        index: main.findIndex((i) => i.choice === list),
      });
    }
    if (action !== 'up' && action !== 'down') return;
    const next = moveChoice(index, action, items.length);
    if (next === index) {
      if (action !== 'up' || repeated || volume === null) return;
      tick('row');
      return setAbove(true);
    }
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
            {now!.game.art && (
              <img
                className="art"
                src={now!.game.art}
                style={{ objectPosition: `center ${now!.game.artHeight ?? 25}%` }}
                alt=""
              />
            )}
            <h1>
              {now!.game.logo ? (
                <img src={now!.game.logo} alt={now!.game.title} />
              ) : (
                now!.game.title
              )}
            </h1>
            <div className="lists" style={{ minHeight: heightOf(choicesOf(now!.game).length) }}>
              <Fade id={now!.list} value={now!}>
                {({ items, index }, old) => (
                  <div className={old ? 'list leaving' : 'list'}>
                    <Choices items={items} index={above ? -1 : index} />
                  </div>
                )}
              </Fade>
            </div>
            <div id="top">
              <Fade id={volume === null ? null : 'headphones'} value={volume}>
                {(loud, gone) => (
                  <Headphones volume={loud!} focused={above} open={tuning} leaving={gone} />
                )}
              </Fade>
              <Clock />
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
