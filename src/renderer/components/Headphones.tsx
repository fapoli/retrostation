interface HeadphonesProps {
  /** How loud they are, from 0 to 100. */
  volume: number;
  focused: boolean;
  open: boolean;
  leaving: boolean;
}

/** The headphones that are plugged in, with their volume in a panel that grows out of the icon. */
export function Headphones({ volume, focused, open, leaving }: HeadphonesProps) {
  return (
    <div className={`headphones${open ? ' open' : ''}${leaving ? ' leaving' : ''}`}>
      <div className={focused ? 'lens focused' : 'lens'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 17.5V12a8 8 0 0 1 16 0v5.5M4 14h2.2A1.3 1.3 0 0 1 7.5 15.3v3.4A1.3 1.3 0 0 1 6.2 20H5.3A1.3 1.3 0 0 1 4 18.7zM20 14h-2.2a1.3 1.3 0 0 0-1.3 1.3v3.4a1.3 1.3 0 0 0 1.3 1.3h.9a1.3 1.3 0 0 0 1.3-1.3z" />
        </svg>
        <p>Headphones</p>
      </div>
      <nav className={open ? 'open' : undefined} aria-hidden={!open}>
        <div className="volume" role="meter" aria-label="Volume" aria-valuenow={volume}>
          <i style={{ height: `${volume}%` }} />
        </div>
      </nav>
    </div>
  );
}
