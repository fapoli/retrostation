import { useEffect, useRef, useState } from 'react';

const EVERY = 50;
/** How many times in a row there has to be none, once there was one. */
const TIMES = 12;

/** The longest wait for the gamepad that was used before, which takes a while to come back. */
const COMING = 5000;

/** Waits for the gamepad to connect since a moment, when there is one that was used before. */
export async function gamepadBack(since: number): Promise<void> {
  const late = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), since + COMING - Date.now());
  });
  for (;;) {
    const state = await Promise.race([window.retrostation.gamepad(), late]);
    if (!state || state.connected !== false || !state.known) return;
    await new Promise((resolve) => setTimeout(resolve, EVERY));
  }
}

/** Whether the computer has just woken up and the gamepad is still coming back. */
export function useWaking(): boolean {
  const [waking, setWaking] = useState(false);
  const turn = useRef(0);
  useEffect(() => {
    window.retrostation.onAwake(() => {
      const mine = ++turn.current;
      setWaking(true);
      void gamepadBack(Date.now())
        .catch(console.error)
        .finally(() => {
          if (mine === turn.current) setWaking(false);
        });
    });
  }, []);
  return waking;
}

/** Whether to ask for a gamepad because there is none. Who is using a keyboard is not asked. */
export function useMissingGamepad(active: boolean): boolean {
  const [asking, setAsking] = useState(false);
  const keyboard = useRef(false);
  const seen = useRef(false);
  const shown = useRef(false);

  useEffect(() => {
    shown.current = asking;
  }, [asking]);

  useEffect(() => {
    const onConnect = (): void => {
      seen.current = true;
      keyboard.current = false;
      setAsking(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      keyboard.current = true;
      if (shown.current) event.stopImmediatePropagation();
      setAsking(false);
    };
    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let times = 0;
    let over = false;
    const look = async (gone = false): Promise<void> => {
      if (keyboard.current) return;
      const now = await window.retrostation.gamepad();
      if (over || keyboard.current) return;
      if (now.silent) return setAsking(true);
      const here = navigator.getGamepads().some((pad) => pad !== null);
      seen.current ||= here;
      if (here || (now.connected === null && !seen.current)) {
        times = 0;
        return setAsking(false);
      }
      if (now.connected) {
        times = 0;
        seen.current = true;
        return setAsking(false);
      }
      times += gone ? TIMES : 1;
      if (times >= TIMES || !seen.current) setAsking(true);
    };
    void look();
    const timer = setInterval(() => void look(), EVERY);
    const onGone = (): void => void look(true);
    window.addEventListener('gamepaddisconnected', onGone);
    return () => {
      over = true;
      window.removeEventListener('gamepaddisconnected', onGone);
      clearInterval(timer);
      setAsking(false);
    };
  }, [active]);

  return asking;
}
