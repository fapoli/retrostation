import { useEffect, useState } from 'react';

/** How long the entrance takes, in milliseconds. */
const ENTRANCE = 1500;

/** Whether a screen has just come into view, so that it makes its entrance. */
export function useEntrance(visible: boolean): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setSeen(true), ENTRANCE);
    return () => {
      clearTimeout(timer);
      setSeen(false);
    };
  }, [visible]);
  return visible && !seen;
}

/** Whether the focus has not moved since an entrance started, so that it comes in with the rest. */
export function useStill(entering: boolean, focus: string): boolean {
  const [last, setLast] = useState({ entering: false, focus, still: false });
  if (last.entering === entering && last.focus === focus) return last.still;
  const still = entering && !last.entering;
  setLast({ entering, focus, still });
  return still;
}

/** How many times a screen has opened, so that each time it starts without what it showed before. */
export function useOpenings(open: boolean): number {
  const [last, setLast] = useState({ open, count: 0 });
  if (last.open === open) return last.count;
  const count = open ? last.count + 1 : last.count;
  setLast({ open, count });
  return count;
}
