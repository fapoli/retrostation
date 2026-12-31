import { useEffect, type CSSProperties, type ReactNode } from 'react';
import type { Avatar, Player } from '../../shared.ts';
import { useEntrance, useOpenings, useStill } from '../entrance.ts';
import { play } from '../sound.ts';
import { DELETES, EDITS, MAX_PLAYERS, NAME_KEYS, type Who } from '../who.ts';
import { Fade } from './Fade.tsx';
import { Keys } from './Keyboard.tsx';
import { Light } from './Light.tsx';
import { CLOUD } from './Power.tsx';

/** A face in a circle, or the first letter of the name until there is a picture. */
export function Face({ avatar, name }: { avatar: Avatar | undefined; name: string }) {
  return (
    <span className="face" style={avatar && ({ '--tint': avatar.color } as CSSProperties)}>
      {avatar?.picture ? <img src={avatar.picture} alt="" /> : [...name][0]}
    </span>
  );
}

interface Props {
  /** What to show, also while it fades out. */
  who: Who;
  /** Whether it covers everything else. */
  open: boolean;
  /** Whether something else is over it for now. */
  covered: boolean;
  /** Whether someone was chosen, and the rest leaves. */
  chosen: boolean;
  players: Player[];
  avatars: Avatar[];
  /** The players with cloud saves. */
  clouds: string[];
  /** The color of the light behind. */
  tint?: string;
  /** Whether the focus is on what is above the players. */
  above: boolean;
  /** What is above the players. */
  children: ReactNode;
}

type AskedProps = Pick<Props, 'who' | 'players' | 'avatars' | 'clouds' | 'above'>;

/** What is asked now. */
function Asked({ who, players, avatars, clouds, above }: AskedProps) {
  return (
    <>
      {who.view === 'people' && (
        <>
          <h1>Who’s playing?</h1>
          <div className="people">
            {players.map((player, i) => (
              <div
                key={player.id}
                style={{ '--turn': i } as CSSProperties}
                className={i === who.index && !above ? 'person focused' : 'person'}
              >
                <Face avatar={avatars.find(({ id }) => id === player.avatar)} name={player.name} />
                {clouds.includes(player.id) && (
                  <span className="badge">
                    <svg viewBox="0.45 0.42 24 24" aria-label="Has cloud saves">
                      <path d={CLOUD} />
                    </svg>
                  </span>
                )}
                <p>{player.name}</p>
              </div>
            ))}
            {players.length < MAX_PLAYERS && (
              <div
                style={{ '--turn': players.length } as CSSProperties}
                className={who.index === players.length && !above ? 'person focused' : 'person'}
              >
                <span className="face">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
                <p>Add player</p>
              </div>
            )}
          </div>
        </>
      )}
      {(who.view === 'edit' || who.view === 'delete') && (
        <>
          <Face
            avatar={avatars.find(({ id }) => id === who.player.avatar)}
            name={who.player.name}
          />
          <h1>{who.view === 'edit' ? who.player.name : `Delete ${who.player.name}?`}</h1>
          {who.view === 'delete' && (
            <p className="warning">
              All of {who.player.name}’s saved games and memory cards will be lost, on every
              console. This can’t be undone. The games stay.
            </p>
          )}
          <ul className="options">
            {(who.view === 'edit' ? EDITS : DELETES).map((text, i) => (
              <li key={text} className={i === who.index ? 'focused' : undefined}>
                {text}
              </li>
            ))}
          </ul>
        </>
      )}
      {who.view === 'deleting' && (
        <>
          <img src="assets/spinner.png" alt="" />
          <p>Deleting {who.player.name}…</p>
        </>
      )}
      {who.view === 'name' && (
        <>
          <h1>What’s your name?</h1>
          <p className={who.name ? 'name' : 'name empty'}>{who.name || 'Name'}</p>
          <div className="keys">
            <Keys keys={NAME_KEYS} focused={who.key} />
          </div>
        </>
      )}
      {who.view === 'avatar' && (
        <>
          <h1>Choose your avatar</h1>
          <div className="faces">
            {avatars.map((avatar, i) => (
              <div key={avatar.id} className={i === who.index ? 'person focused' : 'person'}>
                <Face avatar={avatar} name={avatar.name} />
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Asks who is playing, and the name and avatar of new players, which can be changed later. */
export function WhoScreen({
  who,
  open,
  covered,
  chosen,
  players,
  avatars,
  clouds,
  tint,
  above,
  children,
}: Props) {
  const entering = useEntrance(open && !covered && who.view !== 'deleting');
  const openings = useOpenings(open);
  const greeting = entering && who.view === 'people';
  const still = useStill(greeting, above || who.view !== 'people' ? '' : `${who.index}`);
  useEffect(() => {
    if (greeting) play('players');
  }, [greeting]);
  return (
    <section
      id="who"
      className={[
        who.view,
        entering && 'entering',
        still && 'still',
        chosen && 'chosen',
        !open && 'gone',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-hidden={!open}
    >
      <Light tint={tint} />
      <Fade key={openings} id={who.view} value={who}>
        {(now, leaving) => (
          <div className={`content on-${now.view}${leaving ? ' leaving' : ''}`}>
            <Asked who={now} players={players} avatars={avatars} clouds={clouds} above={above} />
          </div>
        )}
      </Fade>
      {children}
    </section>
  );
}
