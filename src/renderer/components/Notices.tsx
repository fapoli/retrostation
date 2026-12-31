import type { Saving } from '../../shared.ts';
import { Fade } from './Fade.tsx';

const ICONS = {
  done: 'm7.6 12.4 3 3 5.8-6.4',
  download: 'M12 4v11m-5-4.5 5 5 5-5M5 20h14',
};

type Icon = keyof typeof ICONS | 'busy';

/** How many installed games are named, one above the other. */
const NAMED = 4;

interface NoticeProps {
  icon?: Icon;
  /** Softer words before and after the text. */
  before?: string;
  text: string;
  after?: string;
  leaving: boolean;
}

function Notice({ icon, before, text, after, leaving }: NoticeProps) {
  return (
    <p className={leaving ? 'leaving' : undefined}>
      {icon === 'busy' && <img src="assets/spinner.png" alt="" />}
      {icon && icon !== 'busy' && (
        <svg className={icon} viewBox="0 0 24 24" aria-hidden="true">
          <path d={ICONS[icon]} />
        </svg>
      )}
      <span key={text}>
        {before && <small>{before}</small>} {text} {after && <small>{after}</small>}
      </span>
    </p>
  );
}

const SAVING: Record<Saving, { icon?: Icon; text: string }> = {
  saving: { icon: 'busy', text: 'Saving' },
  saved: { icon: 'done', text: 'Saved' },
  failed: { text: 'It could not be saved.' },
};

interface SavingProps {
  saving: Saving;
  leaving: boolean;
}

/** How saving the moment of a game goes, said over the game. */
export function SavingNotice({ saving, leaving }: SavingProps) {
  return <Notice {...SAVING[saving]} leaving={leaving} />;
}

interface Props {
  /** The names of the games installed just now. */
  installed: string[];
  text: string;
  download: { what: string; percent: number } | null;
  /** Whether the system is updating itself. */
  updating: boolean;
}

/** The short messages in the corner, one above the other. */
export function Notices({ installed, text, download, updating }: Props) {
  const progress = !text && download ? download : null;
  return (
    <div id="notices" role="status">
      <Fade id={installed.length > 0 ? 'installed' : null} value={installed}>
        {(titles, leaving) => (
          <>
            {titles.slice(0, NAMED).map((title) => (
              <Notice key={title} icon="done" before="Installed:" text={title} leaving={leaving} />
            ))}
            {titles.length > NAMED && (
              <Notice
                icon="done"
                before="Installed:"
                text={`${titles.length - NAMED} more`}
                leaving={leaving}
              />
            )}
          </>
        )}
      </Fade>
      <Fade id={text || null} value={text}>
        {(words, leaving) => <Notice text={words} leaving={leaving} />}
      </Fade>
      <Fade id={progress && 'download'} value={progress}>
        {(now, leaving) => (
          <Notice
            icon="download"
            before="Downloading:"
            text={now!.what}
            after={`${now!.percent}%`}
            leaving={leaving}
          />
        )}
      </Fade>
      <Fade id={updating ? 'updating' : null} value={updating}>
        {(_, leaving) => <Notice icon="busy" text="System updating…" leaving={leaving} />}
      </Fade>
    </div>
  );
}
