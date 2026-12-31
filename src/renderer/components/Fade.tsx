import { Fragment, useEffect, useState, type ReactNode } from 'react';

/** How long something that leaves is still there, unless told. The styles take less. */
const LEAVE = 600;

interface Layer<T> {
  id: string;
  value: T;
}

interface Props<T> {
  /** What is shown. When it changes, the one before leaves. Null shows nothing. */
  id: string | null;
  /** What it is drawn with, which is kept as it was while it leaves. */
  value: T;
  /** How long it stays while it leaves, in milliseconds. */
  time?: number;
  /** Draws it, and is told when it is leaving. */
  children: (value: T, leaving: boolean) => ReactNode;
}

/** Keeps what goes away for a moment, so that it can leave smoothly. */
export function Fade<T>({ id, value, time = LEAVE, children }: Props<T>) {
  const [now, setNow] = useState({ id, value });
  const [leaving, setLeaving] = useState<Layer<T>[]>([]);
  if (now.id !== id || now.value !== value) {
    setNow({ id, value });
    if (now.id !== id) {
      const others = leaving.filter((layer) => layer.id !== id && layer.id !== now.id);
      setLeaving(now.id === null ? others : [...others, { id: now.id, value: now.value }]);
    }
  }
  useEffect(() => {
    if (leaving.length === 0) return;
    const timer = setTimeout(() => setLeaving([]), time);
    return () => clearTimeout(timer);
  }, [leaving, time]);
  const layers = leaving.map((layer) => ({ ...layer, old: true }));
  if (id !== null) layers.push({ id, value, old: false });
  return layers.map((layer) => (
    <Fragment key={layer.id}>{children(layer.value, layer.old)}</Fragment>
  ));
}
