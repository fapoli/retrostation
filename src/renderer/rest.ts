import { useCallback, useEffect, useRef, useState } from 'react';
import type { Rest } from '../shared.ts';

/** How often to look at the time, and how long to wait when it can't sleep yet. */
const EVERY = 500;
const LATER = 60_000;
/** How long the picture takes to go black before sleeping, as in the styles. */
const FADE = 3000;

/** How dark the picture is, as a class of `#dim`. */
export type Darkness = '' | 'dim' | 'black';

const api = window.retrostation;

/**
 * Dims the picture when nothing is touched for a while, and after longer fades it to black and puts
 * the computer to sleep. Returns how dark it is, and what to call when something is touched, which
 * says if it was black, when what was pressed only wakes it.
 */
export function useRest(
  active: boolean,
  onError: (error: string) => void,
): [Darkness, () => boolean] {
  const [darkness, setDarkness] = useState<Darkness>('');
  const latest = useRef(onError);
  const since = useRef(0);
  const current = useRef<Darkness>('');

  const darken = useCallback((next: Darkness): void => {
    current.current = next;
    setDarkness(next);
  }, []);

  const touch = useCallback((): boolean => {
    const was = current.current === 'black';
    since.current = performance.now();
    darken('');
    return was;
  }, [darken]);

  useEffect(() => {
    latest.current = onError;
  });

  useEffect(() => api.onAwake(() => void touch()), [touch]);

  useEffect(() => {
    if (!active) return;
    since.current = performance.now();
    let rest: Rest | null = null;
    let notBefore = 0;
    void api.rest().then((times) => (rest = times));

    const sleep = async (): Promise<void> => {
      const at = since.current;
      const still = (): boolean => since.current === at;
      if (!(await api.canSleep()) || !still()) return;
      darken('black');
      await new Promise((resolve) => setTimeout(resolve, FADE));
      if (!still()) return;
      const error = await api.power('sleep');
      if (!error) return;
      touch();
      latest.current(error);
    };

    const timer = setInterval(() => {
      const now = performance.now();
      const idle = now - since.current;
      if (!rest || current.current === 'black') return;
      if (idle > rest.dim && current.current === '') darken('dim');
      if (idle < rest.sleep || now < notBefore) return;
      notBefore = now + LATER;
      void sleep();
    }, EVERY);
    return () => {
      clearInterval(timer);
      touch();
    };
  }, [active, darken, touch]);

  return [darkness, touch];
}
