import { memo, useState } from 'react';
import type { Game, System } from '../../shared.ts';
import { useDetails } from '../details.ts';
import type { Item } from '../model.ts';
import { photoOf } from '../photos.ts';

const HUES = [262, 214, 338, 164, 28];

export const hueOf = (title: string): number =>
  HUES[[...title].reduce((total, c) => total + c.charCodeAt(0), 0) % HUES.length];

export const ConsoleLogo = ({ system }: { system: System }) => (
  <img className="console-logo" src={`assets/consoles/${system.logo}`} alt={system.name} />
);

/** The photo of a console, which fades in once it has loaded. */
export function ConsolePhoto({ system }: { system: System }) {
  const [ready, setReady] = useState(false);
  return (
    <img
      className={`console-photo${ready ? ' ready' : ''}`}
      src={photoOf(system)}
      alt=""
      onLoad={() => setReady(true)}
    />
  );
}

function GameFace({ game }: { game: Game }) {
  const details = useDetails(game);
  return (
    <>
      {details?.art && <img className="art" src={details.art} alt="" decoding="async" />}
      <span>{details?.logo ? <img src={details.logo} alt={game.title} /> : game.title}</span>
    </>
  );
}

interface Props {
  item: Item;
  focused: boolean;
  /** Where the tile goes, when it is placed by hand. */
  x?: number;
  y?: number;
  /** A short text in the corner. */
  label?: string;
}

export const Tile = memo(function Tile({ item, focused, x, y, label }: Props) {
  const place = x === undefined ? {} : { left: x, top: y };
  const hue = item.kind === 'game' ? { '--hue': hueOf(item.game.title) } : {};
  return (
    <div
      className={`tile ${item.kind}${focused ? ' focused' : ''}`}
      data-key={item.key}
      style={{ ...place, ...hue }}
    >
      {item.kind === 'game' && <GameFace game={item.game} />}
      {item.kind === 'console' && <ConsoleLogo system={item.system} />}
      {item.kind === 'all' && 'View all'}
      {label && <em>{label}</em>}
    </div>
  );
});
