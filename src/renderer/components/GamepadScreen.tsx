import { Fade } from './Fade.tsx';
import { Light } from './Light.tsx';

const BODY =
  'M78 30C62 26 46 32 39 48L18 104C10 128 20 146 36 146C50 146 58 134 70 120C76 113 82 110 92 110H148C158 110 164 113 170 120C182 134 190 146 204 146C220 146 230 128 222 104L201 48C194 32 178 26 162 30C156 32 152 34 146 34H94C88 34 84 32 78 30Z';

/** Asks for a gamepad when there is none, over everything. */
export function GamepadScreen({ asking, tint }: { asking: boolean; tint?: string }) {
  return (
    <Fade id={asking ? 'asking' : null} value={asking}>
      {(_, leaving) => (
        <section id="gamepad" role="status" className={leaving ? 'leaving' : undefined}>
          <Light tint={tint} />
          <h1>Turn on your gamepad.</h1>
          <div className="orb">
            <i />
            <i />
            <i />
            <svg viewBox="0 0 240 170" aria-hidden="true">
              <path d={BODY} />
              <path d="M82 58v28M68 72h28" />
              <circle cx="158" cy="58" r="3" />
              <circle cx="158" cy="86" r="3" />
              <circle cx="144" cy="72" r="3" />
              <circle cx="172" cy="72" r="3" />
            </svg>
          </div>
          <p>New one? Hold its pair button until the light blinks fast, or plug in a cable.</p>
        </section>
      )}
    </Fade>
  );
}
