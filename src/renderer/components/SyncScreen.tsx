import { useMemo, type CSSProperties } from 'react';
import { encode } from 'uqr';
import { ago } from '../ago.ts';
import { useOpenings } from '../entrance.ts';
import { choicesFor, DELETE, FAILED, OFFERED, REPLACE, type SyncView } from '../sync.ts';
import { Fade } from './Fade.tsx';
import { Light } from './Light.tsx';

/** How many games are seen at once. */
const SEEN = 6;
/** The margin that phones need around a QR code, in squares. */
const QUIET = 3;

/** A QR code with an address. */
function Qr({ address }: { address: string }) {
  const { size, path } = useMemo(() => {
    const { data, size: width } = encode(address, { border: QUIET });
    const squares = data.flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')),
    );
    return { size: width, path: squares.join('') };
  }, [address]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}

/** Tells that a save is not syncing. */
function Alert() {
  return (
    <svg className="alert" viewBox="0 0 24 24" aria-label="Not syncing">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6.8v6.4M12 17v.1" />
    </svg>
  );
}

function Options({ texts, index }: { texts: string[]; index: number }) {
  return (
    <ul className="options">
      {texts.map((text, i) => (
        <li key={text} className={i === index ? 'focused' : undefined}>
          {text}
        </li>
      ))}
    </ul>
  );
}

/** Tells how the list is, or that it is syncing. */
function Status({ syncing, text }: { syncing: boolean; text: string }) {
  return (
    <div className="status">
      <p className={syncing ? 'soft gone' : 'soft'}>{text}</p>
      <p className={syncing ? 'soft' : 'soft gone'}>
        <img src="assets/spinner.png" alt="" />
        Syncing
      </p>
    </div>
  );
}

function Shown({ now, syncing }: { now: SyncView; syncing: boolean }) {
  if (now.view === 'offer') {
    return (
      <>
        <h1>Keep your saves in Google Drive?</h1>
        <p className="soft">
          They sync after each game, so you can go on in another RetroStation. You can also do it
          later, in the menu under your picture.
        </p>
        <Options texts={OFFERED} index={now.index} />
      </>
    );
  }
  if (now.view === 'starting') return <img src="assets/spinner.png" alt="" />;
  if (now.view === 'code') {
    return (
      <>
        <h1>Sync your saves with Google Drive</h1>
        <div className="connect">
          <Qr address={now.address} />
          <div>
            <p className="soft">
              Scan this with your phone, or go to {now.address.replace(/^https:\/\/(www\.)?/, '')}
            </p>
            <p className="code">{now.code}</p>
            <p className="soft">Type this code there and accept.</p>
          </div>
        </div>
      </>
    );
  }
  if (now.view === 'failed') {
    return (
      <>
        <h1>It could not connect</h1>
        <p className="soft">{now.problem}</p>
        <Options texts={FAILED} index={now.index} />
      </>
    );
  }
  if (now.view === 'games') {
    const { games, index } = now;
    const first = Math.max(0, Math.min(index - (SEEN >> 1), games.length - SEEN));
    return (
      <>
        <h1>Cloud saves</h1>
        <Status
          syncing={syncing}
          text={
            games.length > 0
              ? 'They sync by themselves after each game.'
              : 'Your games will appear here after you play them.'
          }
        />
        <div className="games" style={{ '--count': Math.min(games.length, SEEN) } as CSSProperties}>
          <ul style={{ transform: `translateY(calc(var(--line) * ${-first}))` }}>
            {games.map((game, i) => (
              <li key={game.id} className={i === index ? 'focused' : undefined}>
                <span>
                  {game.title}
                  <small>{game.console}</small>
                </span>
                {game.apart ? <Alert /> : <small>{ago(game.at, now.time)}</small>}
              </li>
            ))}
          </ul>
        </div>
        <Options texts={['Stop syncing']} index={index - games.length} />
      </>
    );
  }
  const { game } = now;
  if (now.view === 'syncing') {
    return (
      <>
        <img src="assets/spinner.png" alt="" />
        <p>{game.title}</p>
      </>
    );
  }
  if (now.view === 'game') {
    return (
      <>
        <h1>{game.title}</h1>
        <p className="soft console">{game.console}</p>
        <p className="soft">
          {game.apart
            ? 'It isn’t syncing, because it was also played on another console.'
            : `Saved ${ago(game.at, now.time)}`}
        </p>
        <Options texts={choicesFor(game)} index={now.index} />
      </>
    );
  }
  const replacing = now.view === 'replace';
  return (
    <>
      <h1>{replacing ? 'Replace the save on this console?' : 'Delete the cloud save?'}</h1>
      <p className="soft">
        {replacing
          ? `The cloud save of ${game.title} will replace the one here, and it will sync again.`
          : `The save of ${game.title} on this console stays. It goes back up if you play again.`}
      </p>
      <Options texts={replacing ? REPLACE : DELETE} index={now.index} />
    </>
  );
}

interface Props {
  /** What to show, also while it fades out. */
  now: SyncView;
  open: boolean;
  /** Whether saves are going up or coming down now. */
  syncing: boolean;
  /** The color of the light behind. */
  tint?: string;
}

/** Connects the saves of a player to Google Drive, and lists them. */
export function SyncScreen({ now, open, syncing, tint }: Props) {
  const openings = useOpenings(open);
  return (
    <section id="sync" className={open ? undefined : 'gone'} aria-hidden={!open}>
      <Light tint={tint} />
      <Fade key={openings} id={now.view} value={now}>
        {(view, leaving) => (
          <div className={`content on-${view.view}${leaving ? ' leaving' : ''}`}>
            <Shown now={view} syncing={syncing} />
          </div>
        )}
      </Fade>
    </section>
  );
}
