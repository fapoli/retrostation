import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { paintLight } from '../light.ts';
import { Fade } from './Fade.tsx';

/** How long a color has to stay before the light takes it, in milliseconds. */
const SETTLED = 180;
/** How long the light takes to change, in milliseconds. */
const CHANGE = 900;

/** The light of one color. */
function Glow({ color, leaving }: { color: string; leaving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const paint = (): void => paintLight(canvas.current!, color);
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [color]);
  return <canvas ref={canvas} className={leaving ? 'glow leaving' : 'glow'} />;
}

/**
 * Soft light behind a screen, in the color of a player or in the one of RetroStation. It is the same
 * behind every screen, so that it stays still when they change.
 */
export function Light({ tint = '' }: { tint?: string }) {
  const [shown, setShown] = useState(tint);
  useEffect(() => {
    const timer = setTimeout(() => setShown(tint), SETTLED);
    return () => clearTimeout(timer);
  }, [tint]);
  return (
    <div className="light">
      <Fade id={`light ${shown}`} value={shown} time={CHANGE}>
        {(color, leaving) => <Glow color={color} leaving={leaving} />}
      </Fade>
    </div>
  );
}
