import { useCallback, useEffect, useRef, useState } from 'react';
import type { Network } from '../shared.ts';

const EVERY = 8000;
/** How often to look while it connects. */
const SOON = 1000;
/** How long changes are left to settle before looking. */
const SETTLE = 200;
/** How long it may take to connect again after sleeping. */
const COMING = 20_000;

/** How the computer is connected, and a function to look again now. */
export function useNetwork(active: boolean): [Network | null, () => Promise<void>] {
  const [network, setNetwork] = useState<Network | null>(null);
  /** The last one with internet, and until when it is expected back after sleeping. */
  const before = useRef<Network | null>(null);
  const until = useRef(0);

  const look = useCallback(async () => {
    const now = await window.retrostation.network();
    if (now?.internet) {
      before.current = now;
      until.current = 0;
    }
    const coming = before.current && Date.now() < until.current;
    setNetwork(coming ? { ...before.current!, internet: false, connecting: true } : now);
  }, []);

  useEffect(() => {
    window.retrostation.onAwake(() => {
      if (!before.current) return;
      until.current = Date.now() + COMING;
      setNetwork({ ...before.current, internet: false, connecting: true });
    });
  }, []);

  const playing = useRef(!active);
  useEffect(() => {
    playing.current = !active;
  }, [active]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    window.retrostation.onNetwork(() => {
      clearTimeout(timer);
      timer = setTimeout(() => playing.current || void look(), SETTLE);
    });
  }, [look]);

  const connecting = network?.connecting ?? false;
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => void look(), 0);
    const timer = setInterval(() => void look(), connecting ? SOON : EVERY);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, connecting, look]);
  return [network, look];
}
