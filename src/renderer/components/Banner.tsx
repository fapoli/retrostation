import { useEffect, useState, type CSSProperties } from 'react';
import type { Game } from '../../shared.ts';
import { useDetails } from '../details.ts';
import { describe, type Item } from '../model.ts';
import { ConsoleLogo, ConsolePhoto } from './Tile.tsx';

const FADE = 320;

/** Shows the newest value over the previous one until the newest has faded in. */
function useLayers<T>(value: T): T[] {
  const [layers, setLayers] = useState([value]);
  if (layers.at(-1) !== value) setLayers([...layers.slice(-1), value]);
  useEffect(() => {
    const timer = setTimeout(() => setLayers((all) => all.slice(-1)), FADE);
    return () => clearTimeout(timer);
  }, [value]);
  return layers;
}

/** The picture of the game under the focus, behind everything. */
export function Backdrop({ item }: { item: Item | null }) {
  const details = useDetails(item?.kind === 'game' ? item.game : null);
  const art = details?.art ?? null;
  const height = details?.artHeight;
  const [ready, setReady] = useState<{ url: string; height?: number } | null>(null);
  useEffect(() => {
    let current = true;
    const image = new Image();
    image.src = art ?? '';
    const show = (): void => {
      if (current) setReady(art ? { url: art, height } : null);
    };
    if (art) image.decode().then(show, show);
    else show();
    return () => {
      current = false;
    };
  }, [art, height]);
  const layers = useLayers(ready);
  return (
    <div id="backdrop">
      {layers.map(
        (layer, i) =>
          layer && (
            <img
              key={layer.url}
              src={layer.url}
              style={{ '--height': layer.height } as CSSProperties}
              alt=""
              className={i === layers.length - 1 ? 'entering' : 'leaving'}
            />
          ),
      )}
      {ready === null && layers.length > 1 && <div className="entering" />}
    </div>
  );
}

function GameText({ game }: { game: Game }) {
  const details = useDetails(game);
  return (
    <header className="banner">
      <h1>{details?.logo ? <img src={details.logo} alt={game.title} /> : game.title}</h1>
      <p className="facts">{describe(game, details)}</p>
      <p className="summary">{details?.summary}</p>
    </header>
  );
}

/** The top of the screen: what the focus is on. */
export function Banner({ item }: { item: Item | null }) {
  const game = item?.kind === 'game' ? item.game : null;
  return (
    <div className="text" key={item?.key}>
      {game && <GameText game={game} />}
      {item && item.kind !== 'game' && (
        <header className="banner console">
          <h1>
            <ConsoleLogo system={item.system} />
          </h1>
          <ConsolePhoto system={item.system} />
        </header>
      )}
    </div>
  );
}
