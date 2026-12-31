import { memo, useLayoutEffect, useRef, useState } from 'react';
import { useGlide } from '../glide.ts';
import type { Row } from '../model.ts';
import { rowTarget, scrollTarget, type Focus } from '../nav.ts';
import { Tile } from './Tile.tsx';

interface StripProps {
  row: Row;
  column: number;
  current: boolean;
  viewport: string;
}

const Strip = memo(function Strip({ row, column, current, viewport }: StripProps) {
  const track = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState(0);
  useLayoutEffect(() => {
    const { children, offsetWidth, parentElement } = track.current!;
    const [first, tile] = [children[0], children[column]] as HTMLElement[];
    const offset = tile.offsetLeft - first.offsetLeft;
    setTarget(scrollTarget(offset, offsetWidth, parentElement!.clientWidth));
  }, [column, row, viewport]);
  useGlide(track, 'X', target);
  return (
    <section className={current ? 'row current' : 'row'}>
      <h2>{row.name}</h2>
      <div className="strip">
        <div className="track" ref={track}>
          {row.items.map((item, i) => (
            <Tile key={item.key} item={item} focused={current && i === column} />
          ))}
        </div>
      </div>
    </section>
  );
});

interface Props {
  rows: Row[];
  focus: Focus;
  /** Changes with the window size. */
  viewport: string;
  behind: boolean;
}

/** The start screen. */
export function Home({ rows, focus, viewport, behind }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState(0);
  useLayoutEffect(() => {
    const { children, parentElement } = list.current!;
    const bottoms = ([...children] as HTMLElement[]).map((row) => row.offsetTop + row.offsetHeight);
    setTarget(rowTarget(bottoms, focus.row, parentElement!.clientHeight));
  }, [focus.row, rows, viewport]);
  useGlide(list, 'Y', target);
  return (
    <div className={behind ? 'view home behind' : 'view home'}>
      <div className="list" ref={list}>
        {rows.map((row, i) => (
          <Strip
            key={row.name}
            row={row}
            column={focus.columns[i] ?? 0}
            current={i === focus.row && !behind}
            viewport={viewport}
          />
        ))}
      </div>
    </div>
  );
}
