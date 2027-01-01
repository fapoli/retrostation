import { useEffect, useState } from 'react';
import { tick } from './input.ts';
import type { Action } from './repeater.ts';
import { play } from './sound.ts';

/** How much each press changes the volume, out of 100. */
const STEP = 5;

interface HeadphonesState {
  /** How loud they are, from 0 to 100, or null when there are none. */
  volume: number | null;
  /** Whether their volume is being changed. */
  open: boolean;
  setOpen(open: boolean): void;
  /** What the buttons do while the volume is open. */
  tune(action: Action, repeated: boolean): void;
}

/** The headphones that are plugged in, and the panel with their volume. */
export function useHeadphones(): HeadphonesState {
  const [volume, setVolume] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hear = (now: number | null): void => {
      setVolume(now);
      if (now === null) setOpen(false);
    };
    window.retrostation.onHeadphones(hear);
    void window.retrostation.headphones().then(hear);
  }, []);

  const tune = (action: Action, repeated: boolean): void => {
    if (action === 'back' || action === 'open') {
      play('back');
      return setOpen(false);
    }
    if (volume === null || (action !== 'up' && action !== 'down')) return;
    const next = Math.min(100, Math.max(0, volume + (action === 'down' ? -STEP : STEP)));
    if (next === volume) return;
    tick('move', repeated);
    setVolume(next);
    window.retrostation.setHeadphones(next);
  };
  return { volume, open, setOpen, tune };
}
