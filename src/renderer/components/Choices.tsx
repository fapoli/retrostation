export interface Choice {
  text: string;
  /** Its drawing, as SVG paths in a box of 24. */
  icon: string;
  note?: string;
}

/** A list of choices, one under the other. */
export function Choices({ items, index }: { items: Choice[]; index: number }) {
  return (
    <ul className="choices">
      {items.map(({ text, icon, note }, i) => (
        <li key={text} className={i === index ? 'focused' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={icon} />
          </svg>
          {text}
          {note && <span>{note}</span>}
        </li>
      ))}
    </ul>
  );
}
