import { useLayoutEffect, useRef, type RefObject } from 'react';

/** How fast the spring is. It is held back just enough to never go too far. */
const SPEED = 30;
const MAX_FRAME = 1 / 30;
const SUBSTEP = 1 / 960;

/** Targets that come closer together than this, in seconds, make one steady movement. */
const STEADY = 0.2;

/** Something on a spring tied to a goal, which jumps or travels to the target. */
export interface Glide {
  position: number;
  speed: number;
  goal: number;
  target: number;
  /** Seconds the goal still needs to get to the target. */
  travel: number;
}

export const still = (position: number): Glide => ({
  position,
  speed: 0,
  goal: position,
  target: position,
  travel: 0,
});

/** Sends a glide to a new target, some seconds after the previous one. */
export function aim(glide: Glide, target: number, sinceLast: number): Glide {
  if (sinceLast < STEADY) return { ...glide, target, travel: sinceLast };
  return { ...glide, target, goal: target, travel: 0 };
}

/** Moves a glide for some seconds. */
export function advance(glide: Glide, seconds: number): Glide {
  let { position, speed, goal, travel } = glide;
  const { target } = glide;
  const count = Math.ceil(seconds / SUBSTEP);
  const time = seconds / count;
  for (let i = 0; i < count; i++) {
    goal = travel > time ? goal + ((target - goal) * time) / travel : target;
    travel = Math.max(0, travel - time);
    speed += (SPEED * SPEED * (goal - position) - 2 * SPEED * speed) * time;
    position += speed * time;
  }
  return { position, speed, goal, target, travel };
}

/**
 * Slides an element so that the given offset is at the start of its container. A new target
 * continues the movement under way. Jumps longer than maxDistance start closer to the target.
 */
export function useGlide(
  ref: RefObject<HTMLElement | null>,
  axis: 'X' | 'Y',
  target: number,
  maxDistance = Infinity,
): void {
  const state = useRef<{ glide: Glide | null; aimed: number; frame: number }>({
    glide: null,
    aimed: 0,
    frame: 0,
  });

  useLayoutEffect(() => {
    const s = state.current;
    const draw = (position: number): void => {
      if (ref.current) ref.current.style.transform = `translate${axis}(${-position}px)`;
    };
    let last = performance.now();
    if (!s.glide) {
      s.glide = still(target);
      draw(target);
      return;
    }
    if (s.glide.target === target) return;
    const nearer = (point: number): number =>
      Math.min(target + maxDistance, Math.max(target - maxDistance, point));
    const near = { ...s.glide, position: nearer(s.glide.position), goal: nearer(s.glide.goal) };
    s.glide = aim(near, target, (last - s.aimed) / 1000);
    s.aimed = last;
    if (s.frame) return;
    const step = (now: number): void => {
      if (!s.glide) return;
      const seconds = Math.min(MAX_FRAME, (now - last) / 1000);
      last = now;
      if (seconds > 0) s.glide = advance(s.glide, seconds);
      const { position, speed, target: end, travel } = s.glide;
      const arrived = travel === 0 && Math.abs(position - end) < 0.3 && Math.abs(speed) < 6;
      if (arrived) s.glide = still(end);
      draw(s.glide.position);
      s.frame = arrived ? 0 : requestAnimationFrame(step);
    };
    s.frame = requestAnimationFrame(step);
  }, [ref, axis, target, maxDistance]);

  useLayoutEffect(() => {
    const s = state.current;
    return () => {
      cancelAnimationFrame(s.frame);
      s.frame = 0;
    };
  }, []);
}
