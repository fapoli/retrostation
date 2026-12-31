import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Library } from '../../shared.ts';
import { useDetails } from '../details.ts';
import { useGlide } from '../glide.ts';
import { describe, gameItem } from '../model.ts';
import { scrollTarget } from '../nav.ts';
import { KEYS, RESULT_COLUMNS, type Search } from '../search.ts';
import { Keys } from './Keyboard.tsx';
import { Tile } from './Tile.tsx';

interface Props {
  search: Search;
  library: Library;
  viewport: string;
  leaving: boolean;
}

/** What is known about the focused result, under the keyboard. */
function Summary({ search, library }: Pick<Props, 'search' | 'library'>) {
  const game = search.onResults ? (search.results[search.index] ?? null) : null;
  const details = useDetails(game);
  if (!game) return null;
  return (
    <div className="about" key={game.path}>
      <h3>{game.title}</h3>
      <p className="facts">{library.systems.find((s) => s.id === game.system)?.name}</p>
      <p className="facts">{describe(game, details)}</p>
      <p className="summary">{details?.summary}</p>
    </div>
  );
}

/** The search: an on-screen keyboard and, next to it, the games found so far. */
export function SearchScreen({ search, library, viewport, leaving }: Props) {
  const { query, results, onResults, index } = search;
  const view = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState(0);
  useLayoutEffect(() => {
    const tile = grid.current!.children[index - (index % RESULT_COLUMNS)] as
      HTMLElement | undefined;
    const first = grid.current!.children[0] as HTMLElement | undefined;
    const offset = tile && first ? tile.offsetTop - first.offsetTop : 0;
    setTarget(scrollTarget(offset, grid.current!.offsetHeight, view.current!.clientHeight));
  }, [index, results, viewport]);
  useGlide(grid, 'Y', target);

  const items = useMemo(() => results.map(gameItem), [results]);
  const names = useMemo(() => new Map(library.systems.map((s) => [s.id, s.name])), [library]);
  return (
    <div className={leaving ? 'view search leaving' : 'view search'}>
      <p className={query ? 'query' : 'query empty'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
        <span>{query || 'Search'}</span>
      </p>
      <div className="keyboard">
        <Keys keys={KEYS} focused={onResults ? -1 : search.key} />
        <Summary search={search} library={library} />
      </div>
      <div className="results" ref={view}>
        <div className="found" ref={grid}>
          {items.map((item, i) => (
            <Tile
              key={item.key}
              item={item}
              focused={onResults && i === index}
              label={item.kind === 'game' ? names.get(item.game.system) : undefined}
            />
          ))}
        </div>
        {results.length === 0 && (
          <p className="none">
            {query.trim() ? `No games match “${query.trim()}”.` : 'There are no games yet.'}
          </p>
        )}
      </div>
    </div>
  );
}
