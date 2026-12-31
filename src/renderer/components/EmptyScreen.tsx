import type { Library } from '../../shared.ts';
import { Fade } from './Fade.tsx';
import { Light } from './Light.tsx';

interface Props {
  library: Library;
  /** The color of the light behind. */
  tint?: string;
}

/** Tells how to add games while there are none. */
export function EmptyScreen({ library, tint }: Props) {
  const { games, romsDir, canTurnOff } = library;
  return (
    <Fade id={games.length === 0 ? 'empty' : null} value={null}>
      {(_, leaving) => (
        <section id="empty" className={leaving ? 'leaving' : undefined} role="status">
          <Light tint={tint} />
          <h1>Your collection is empty</h1>
          {canTurnOff ? (
            <p>
              When this console is on your network, your computers see it as a drive named
              RetroStation.
              <br />
              Copy your games to its Games folder and they will appear here.
            </p>
          ) : (
            <p>Copy your games to {romsDir} and they will appear here.</p>
          )}
        </section>
      )}
    </Fade>
  );
}
