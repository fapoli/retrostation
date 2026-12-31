/** The animation from a tile to the game and back. */
const GROW = { duration: 420, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'forwards' } as const;
const DARKEN = { duration: 220, easing: 'ease-in', fill: 'forwards' } as const;

/** Runs an animation and waits for its end. */
async function run(
  element: HTMLElement,
  frames: Keyframe[],
  options: KeyframeAnimationOptions,
): Promise<void> {
  await element.animate(frames, options).finished;
}

const focusedTile = (): HTMLElement | null =>
  document.querySelector('.view:not(.behind):not(.leaving) .tile.focused');

/** The transform that puts a full-screen element exactly over a tile. */
function over(tile: HTMLElement): string {
  const { left, top, width, height } = tile.getBoundingClientRect();
  return `translate(${left}px, ${top}px) scale(${width / innerWidth}, ${height / innerHeight})`;
}

/** Grows a copy of the focused tile until it covers the screen, then fades it to black. */
export async function enterGame(stage: HTMLElement): Promise<void> {
  const tile = focusedTile();
  const art = tile?.querySelector<HTMLImageElement>('.art');
  const cover = document.createElement('div');
  cover.className = 'cover';
  if (tile) cover.style.setProperty('--hue', tile.style.getPropertyValue('--hue'));
  if (art) cover.style.backgroundImage = `url("${art.src}")`;
  stage.replaceChildren(cover);
  const from = tile ? over(tile) : 'scale(1)';
  await run(cover, [{ transform: from }, { transform: 'none' }], GROW);
  await run(cover, [{ filter: 'brightness(1)' }, { filter: 'brightness(0)' }], DARKEN);
}

/** Shrinks the cover back into the focused tile. */
export async function leaveGame(stage: HTMLElement): Promise<void> {
  const cover = stage.firstElementChild as HTMLElement | null;
  const tile = focusedTile();
  if (!cover) return;
  await run(cover, [{ filter: 'brightness(0)' }, { filter: 'brightness(1)' }], DARKEN);
  const to = tile ? over(tile) : 'scale(1.1)';
  await run(cover, [{ transform: 'none' }, { transform: to }], GROW);
  stage.replaceChildren();
}
