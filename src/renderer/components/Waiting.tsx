import { Light } from './Light.tsx';

export interface Wait {
  open: boolean;
  text: string;
  /** Something softer, under the text. */
  note?: string;
  /** Whether it hides everything, because RetroStation is about to close. */
  final?: boolean;
  /** Whether it has the light of the other screens behind, and when that goes dark. */
  light?: 'on' | 'off';
}

interface Props extends Wait {
  progress: number | null;
  /** The color of the light. */
  tint?: string;
}

/** What covers everything while there is something to wait for. */
export function Waiting({ open, text, note, final, light, progress, tint }: Props) {
  return (
    <div
      id="waiting"
      className={[open && 'open', final && 'final', light && 'lit', light === 'off' && 'dark']
        .filter(Boolean)
        .join(' ')}
      role="status"
    >
      {light && <Light tint={tint} />}
      <img src="assets/spinner.png" alt="" />
      <p>
        {text}
        {note && <span>{note}</span>}
        {progress !== null && <span>{progress}%</span>}
      </p>
    </div>
  );
}
