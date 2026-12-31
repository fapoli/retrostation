/** The number of Select on a gamepad, and how often the gamepad is looked at. */
const SELECT = 8;
const EVERY = 16;

/**
 * Calls onTap when Select is pressed and let go without another button. With one, it is a shortcut.
 * Returns how to stop.
 */
export function watchSelect(onTap: () => void): () => void {
  let held = false;
  let used = true;
  let before = new Set<number>();
  const timer = setInterval(() => {
    const pad = navigator.getGamepads().find((pad) => pad !== null);
    const down = new Set(pad?.buttons.flatMap((button, i) => (button.pressed ? [i] : [])));
    const select = down.delete(SELECT);
    if (select && !held) used = false;
    if (select && [...down].some((button) => !before.has(button))) used = true;
    if (!select && held && !used) onTap();
    held = select;
    before = down;
  }, EVERY);
  return () => clearInterval(timer);
}
