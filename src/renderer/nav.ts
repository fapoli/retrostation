export type Move = 'up' | 'down' | 'left' | 'right' | 'pageLeft' | 'pageRight';

/** Where the focus is: a row, and the column each row was left at. */
export interface Focus {
  row: number;
  columns: number[];
}

const PAGE = 5;
const clamp = (value: number, length: number): number =>
  Math.max(0, Math.min(value, Math.max(0, length - 1)));

/** Moves the focus over rows of the given lengths. Each row remembers its own column. */
export function move(focus: Focus, action: Move, lengths: number[]): Focus {
  const columns = lengths.map((length, i) => clamp(focus.columns[i] ?? 0, length));
  let row = clamp(focus.row, lengths.length);
  if (action === 'up' || action === 'down') {
    row = clamp(row + (action === 'down' ? 1 : -1), lengths.length);
  } else {
    const step = { left: -1, right: 1, pageLeft: -PAGE, pageRight: PAGE }[action];
    columns[row] = clamp((columns[row] ?? 0) + step, lengths[row] ?? 0);
  }
  return { row, columns };
}

/** The letter a title is filed under. Anything that is not a letter goes under "#". */
export function letterOf(title: string): string {
  const first = title.normalize('NFD').charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

/** Moves the focus over a grid of sorted titles. The page moves jump to another letter. */
export function moveInGrid(index: number, action: Move, titles: string[], columns: number): number {
  const last = titles.length - 1;
  if (action === 'left') return Math.max(0, index - 1);
  if (action === 'right') return Math.min(last, index + 1);
  if (action === 'up') return index < columns ? index : index - columns;
  if (action === 'down') {
    const onLastRow = Math.floor(index / columns) === Math.floor(last / columns);
    return onLastRow ? index : Math.min(last, index + columns);
  }
  const starts = titles
    .map((_, i) => i)
    .filter((i) => i === 0 || letterOf(titles[i]) !== letterOf(titles[i - 1]));
  if (action === 'pageRight') return starts.find((i) => i > index) ?? last;
  return starts.findLast((i) => i < index) ?? 0;
}

/** How far to scroll to bring something to the start of the view without passing the end. */
export const scrollTarget = (offset: number, content: number, view: number): number =>
  Math.max(0, Math.min(offset, content - view));

/**
 * How far to scroll so that the focused row is the first one, or near the end, so that the last
 * rows stay in place. There is always a whole row at the top, never the end of one.
 */
export function rowTarget(bottoms: number[], focused: number, view: number): number {
  const top = (row: number): number => bottoms[row - 1] ?? 0;
  let first = focused;
  while (first > 0 && bottoms[bottoms.length - 1] - top(first - 1) <= view) first--;
  return top(first);
}

/** The choice under the focus after an action, with the focus at `choice` before it. */
export function moveChoice(choice: number, action: string, count: number): number {
  const step = { left: -1, up: -1, right: 1, down: 1 }[action] ?? 0;
  return Math.min(count - 1, Math.max(0, choice + step));
}
