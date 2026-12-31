import type { Network } from '../../shared.ts';

const ARCS = [
  'M9 15.6a4.3 4.3 0 0 1 6 0',
  'M6 12.4a8.6 8.6 0 0 1 12 0',
  'M3 9.2a12.9 12.9 0 0 1 18 0',
];

interface WavesProps {
  signal: number;
  off?: boolean;
  /** Whether it is connecting, when the waves light up one after another. */
  busy?: boolean;
}

/** The waves of the Wi-Fi, with the ones it doesn't reach softer. */
export function Waves({ signal, off = false, busy = false }: WavesProps) {
  const level = off ? 0 : Math.ceil((signal / 100) * ARCS.length);
  return (
    <svg className={busy ? 'waves busy' : 'waves'} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19h.01" />
      {ARCS.map((arc, i) => (
        <path key={arc} className={i < Math.max(off ? 0 : 1, level) ? undefined : 'soft'} d={arc} />
      ))}
      {off && <path d="M4 3.5l16 17" />}
    </svg>
  );
}

function Drawing({ by, signal, internet, connecting }: Network) {
  if (by !== 'cable') {
    return <Waves signal={signal} off={!internet && !connecting} busy={connecting} />;
  }
  return (
    <svg className={connecting ? 'cable busy' : 'cable'} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 5h15v10.5H16V19H8v-3.5H4.5zM9 8.5v2.5M12 8.5v2.5M15 8.5v2.5" />
      {!internet && !connecting && <path d="M3 3l18 18" />}
    </svg>
  );
}

/** How the computer is connected, crossed out without internet. With Wi-Fi, it opens the networks. */
export function NetworkIcon({ network, focused }: { network: Network; focused: boolean }) {
  return (
    <div className={focused ? 'lens focused' : 'lens'}>
      <Drawing {...network} />
      <p>Wi-Fi</p>
    </div>
  );
}
