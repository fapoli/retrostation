import { useEffect, useState } from 'react';
import { gamepadBack } from '../gamepad.ts';
import { play, wakeSound } from '../sound.ts';
import { Light } from './Light.tsx';

/** How long the intro lasts at least, and its way out, in milliseconds. */
const INTRO = 2000;
const EXIT = 520;
/** Whether this computer only runs RetroStation, on a TV. It is covered by a spinner until the intro. */
const ON_TV = location.search === '?tv';
/** The longest wait before the intro, in milliseconds. */
const PATIENCE = ON_TV ? 8000 : 3000;
/** How long a TV takes to show a new picture and to be heard, in seconds. */
const TV_DELAY = 1.8;
/** How long the light takes to come out of the dark, in milliseconds. */
const FADE = 950;

/** Waits until several frames in a row have been on time. */
async function smooth(): Promise<void> {
  let last = performance.now();
  for (let good = 0; good < 12;) {
    const now = await new Promise<number>(requestAnimationFrame);
    good = now - last < 25 ? good + 1 : 0;
    last = now;
  }
}

const INVADER = [
  '..#.....#..',
  '...#...#...',
  '..#######..',
  '.##.###.##.',
  '###########',
  '#.#######.#',
  '#.#.....#.#',
  '...##.##...',
];
/** The invader. Its pixels pop in from the centre outwards. */
function Invader() {
  return (
    <div className="invader">
      {INVADER.flatMap((row, y) =>
        [...row].map((cell, x) => {
          if (cell !== '#') return null;
          const delay = Math.hypot(x - 5, (y - 3.5) * 1.2) * 62;
          const place = { gridArea: `${y + 1} / ${x + 1}`, animationDelay: `${delay}ms` };
          return <i key={`${x},${y}`} style={place} />;
        }),
      )}
    </div>
  );
}

interface Props {
  /** Whether what comes after can be shown. */
  ready: boolean;
  /** The color of the player who is asked for first. */
  tint?: string;
  onLeave: () => void;
  onDone: () => void;
}

/** The intro. It waits for everything to be ready to play it well, and for the gamepad. Any key or button skips it. */
export function Splash({ ready, tint, onLeave, onDone }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [joined, setJoined] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [over, setOver] = useState(false);
  const prepared = loaded && joined;
  const leaving = over && ready;

  useEffect(() => {
    if (!ON_TV) void wakeSound(0);
    void gamepadBack(performance.timeOrigin).finally(() => setJoined(true));
    const timer = setTimeout(() => setLoaded(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const sound = window.retrostation.soundReady().then(() => wakeSound(ON_TV ? TV_DELAY : 0));
    void Promise.all([smooth(), sound]).then(() => setLoaded(true));
  }, [ready]);

  useEffect(() => {
    if (!prepared) return;
    window.retrostation.announceIntro();
    const timer = setTimeout(() => setPlaying(true), FADE);
    return () => clearTimeout(timer);
  }, [prepared]);

  useEffect(() => {
    if (!playing) return;
    play('splash');
    const end = (): void => setOver(true);
    const timer = setTimeout(end, INTRO);
    let frame = 0;
    const poll = (): void => {
      const pads = navigator.getGamepads();
      if (pads.some((pad) => pad?.buttons.some((button) => button.pressed))) return end();
      frame = requestAnimationFrame(poll);
    };
    poll();
    window.addEventListener('keydown', end);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', end);
    };
  }, [playing]);

  useEffect(() => {
    if (!leaving) return;
    onLeave();
    const timer = setTimeout(onDone, EXIT);
    return () => clearTimeout(timer);
  }, [leaving, onLeave, onDone]);

  return (
    <div id="splash" className={`${prepared ? 'lit' : ''} ${leaving ? 'leaving' : ''}`}>
      <Light tint={tint} />
      {playing && (
        <>
          <Invader />
          <p>
            RETRO<b>STATION</b>
          </p>
        </>
      )}
    </div>
  );
}
