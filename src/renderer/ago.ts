const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];
const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** How long ago a time was, in words. */
export function ago(time: number, now: number): string {
  for (const [unit, length] of UNITS) {
    const count = Math.floor((now - time) / length);
    if (count > 0) return format.format(-count, unit);
  }
  return 'just now';
}
