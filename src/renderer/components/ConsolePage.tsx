import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Game, System } from '../../shared.ts';
import { useGlide } from '../glide.ts';
import { gameItem } from '../model.ts';
import { letterOf, scrollTarget } from '../nav.ts';
import { Tile } from './Tile.tsx';

export const COLUMNS = 5;
/** Sizes in hundredths of the window width. */
const TILE = 17.2;
const GAP = 1.5;
/** Rows kept above and below the visible ones. */
const MARGIN = 3;

interface Props {
  system: System;
  games: Game[];
  index: number;
  viewport: string;
  leaving: boolean;
  behind: boolean;
}

/** Every game of a console in a grid. Only the tiles around the visible ones exist. */
export function ConsolePage({ system, games, index, viewport, leaving, behind }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => setHeight(grid.current!.clientHeight), [viewport]);

  const unit = window.innerWidth / 100;
  const stepX = (TILE + GAP) * unit;
  const stepY = ((TILE * 9) / 16 + GAP) * unit;
  const items = useMemo(() => games.map(gameItem), [games]);
  const content = Math.ceil(games.length / COLUMNS) * stepY + GAP * unit;
  const target = scrollTarget(Math.floor(index / COLUMNS) * stepY, content, height);
  useGlide(canvas, 'Y', target, stepY * 2);

  const top = Math.max(0, Math.floor(target / stepY) - MARGIN);
  const bottom = Math.ceil((target + height) / stepY) + MARGIN;
  return (
    <div className={`view page${leaving ? ' leaving' : ''}${behind ? ' behind' : ''}`}>
      <h2>
        {system.name}
        <span>{letterOf(games[index]?.title ?? '')}</span>
      </h2>
      <div className="grid" ref={grid}>
        <div className="canvas" ref={canvas}>
          {items.slice(top * COLUMNS, bottom * COLUMNS).map((item, offset) => {
            const i = top * COLUMNS + offset;
            return (
              <Tile
                key={item.key}
                item={item}
                focused={i === index}
                x={(i % COLUMNS) * stepX}
                y={Math.floor(i / COLUMNS) * stepY}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
