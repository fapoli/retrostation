import { useEffect, useRef, useState } from 'react';
import type { Wifi } from '../../shared.ts';
import { useOpenings } from '../entrance.ts';
import { ASKED, choicesFor, PASSWORD_KEYS, placeOf, type WifiView } from '../wifi.ts';
import { Fade } from './Fade.tsx';
import { Keys } from './Keyboard.tsx';
import { Light } from './Light.tsx';
import { Waves } from './NetworkIcon.tsx';

/** How many networks are seen at once. */
const SEEN = 7;
/** How long the last letter of the password is seen, in milliseconds. */
const LAST_SEEN = 1000;

interface Props {
  /** What to show, also while it fades out. */
  now: WifiView;
  open: boolean;
  /** The networks in reach, or null until they are known. */
  list: Wifi[] | null;
  /** The color of the light behind. */
  tint?: string;
}

/** A password as dots, where the last letter is seen for a moment after typing it. */
function Secret({ text }: { text: string }) {
  const [seen, setSeen] = useState(false);
  const before = useRef(text);
  useEffect(() => {
    const typed = text.length > before.current.length;
    before.current = text;
    setSeen(typed);
    if (!typed) return;
    const timer = setTimeout(() => setSeen(false), LAST_SEEN);
    return () => clearTimeout(timer);
  }, [text]);
  const letters = [...text];
  const last = seen ? letters.pop() : '';
  return (
    <span>
      {'•'.repeat(letters.length)}
      {last}
    </span>
  );
}

/** What is asked now. */
function Asked({ now, list }: Pick<Props, 'now' | 'list'>) {
  const index = now.view === 'list' ? now.index : 0;
  const first = Math.max(0, Math.min(index - (SEEN >> 1), (list?.length ?? 0) - SEEN));
  return (
    <>
      {now.view === 'list' && (
        <>
          <h1>Wi-Fi</h1>
          {now.problem && <p className="problem">{now.problem}</p>}
          {!list?.length && (
            <p className="soft">{list ? 'No networks in reach' : 'Looking for networks…'}</p>
          )}
          <div className="networks">
            <ul style={{ transform: `translateY(calc(var(--line) * ${-first}))` }}>
              {list?.map((wifi, i) => (
                <li key={wifi.name} className={i === index ? 'focused' : undefined}>
                  <Waves signal={wifi.signal} />
                  <span>{wifi.name}</span>
                  {(wifi.connected || wifi.known) && (
                    <small>{wifi.connected ? 'Connected' : 'Saved'}</small>
                  )}
                  {wifi.locked && !wifi.known && (
                    <svg viewBox="0 0 24 24" aria-label="Has a password">
                      <path d="M6 11h12v8.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
                    </svg>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {(now.view === 'ask' || now.view === 'known') && (
        <>
          <h1>{now.view === 'ask' ? 'Connect to the internet' : now.wifi.name}</h1>
          {now.view === 'ask' && (
            <p className="soft">Set up your Wi-Fi, or plug in a network cable.</p>
          )}
          <ul className="options">
            {(now.view === 'ask' ? ASKED : choicesFor(now.wifi)).map((text, i) => (
              <li key={text} className={i === now.index ? 'focused' : undefined}>
                {text}
              </li>
            ))}
          </ul>
        </>
      )}
      {now.view === 'password' && (
        <>
          <h1>Password for {now.name}</h1>
          <p className={now.password ? 'name' : 'name empty'}>
            {!now.password && 'Password'}
            <Secret text={now.password} />
          </p>
          <p className="problem">{now.problem}</p>
          <div className="keys">
            <Keys keys={PASSWORD_KEYS[now.keys]} focused={placeOf(now.keys, now.key)} />
          </div>
        </>
      )}
      {now.view === 'joining' && (
        <>
          <img src="assets/spinner.png" alt="" />
          <p>Connecting to {now.name}…</p>
        </>
      )}
    </>
  );
}

/** Chooses the Wi-Fi of the computer, and asks for its password. */
export function WifiScreen({ now, open, list, tint }: Props) {
  const openings = useOpenings(open);
  return (
    <section id="wifi" className={open ? undefined : 'gone'} aria-hidden={!open}>
      <Light tint={tint} />
      <Fade key={openings} id={now.view} value={now}>
        {(view, leaving) => (
          <div className={`content on-${view.view}${leaving ? ' leaving' : ''}`}>
            <Asked now={view} list={list} />
          </div>
        )}
      </Fade>
    </section>
  );
}
