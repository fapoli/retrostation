/** The drawings of the keys that aren't a character. */
const ICONS: Record<string, string> = {
  space: 'M4 10v5h16v-5',
  delete: 'M9 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-6-6zm3.5 3.7 4.6 4.6m0-4.6-4.6 4.6',
  clear: 'm6.5 6.5 11 11m0-11-11 11',
  done: 'm5 12.5 4.5 4.5L19 7.5',
};

/** The keys of an on-screen keyboard, to be placed in a grid. */
export function Keys({ keys, focused }: { keys: string[]; focused: number }) {
  return keys.map((key, i) => (
    <div
      key={key}
      className={`key${key.length > 1 ? ' wide' : ''}${i === focused ? ' focused' : ''}`}
    >
      {ICONS[key] ? (
        <svg viewBox="0 0 24 24" role="img" aria-label={key}>
          <path d={ICONS[key]} />
        </svg>
      ) : (
        key
      )}
    </div>
  ));
}
