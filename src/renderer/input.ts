import { useEffect, useRef } from 'react';
import { Repeater, type Action } from './repeater.ts';
import { play } from './sound.ts';

/** The gamepad that made the last step, if it was one. */
let inUse: Gamepad | null = null;

/** One step of an action. */
export interface Step {
  /** Whether it came too soon after the same button, so it does nothing. */
  double: boolean;
  action: Action;
  repeated: boolean;
}

const KEYS: Record<string, Action> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  PageUp: 'pageLeft',
  PageDown: 'pageRight',
  Enter: 'open',
  Escape: 'back',
  Backspace: 'back',
  r: 'rescan',
  m: 'mute',
  p: 'home',
  '/': 'search',
  Tab: 'search',
};

/** The keys that still do something while the others type. */
const TYPING_KEYS: Record<string, Action> = {
  ...Object.fromEntries(Object.entries(KEYS).filter(([key]) => key.length > 1)),
  Backspace: 'delete',
};

const BUTTONS: Record<number, Action> = {
  0: 'open',
  1: 'back',
  2: 'delete',
  3: 'search',
  4: 'pageLeft',
  5: 'pageRight',
  8: 'home',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
  16: 'home',
};

/** The longest press of the home button, in milliseconds. Held for longer it turns the gamepad off. */
const SHORT = 600;

/** The keys that are down. */
const held = new Set<string>();
window.addEventListener('keydown', (event) => held.add(event.code));
window.addEventListener('keyup', (event) => held.delete(event.code));
window.addEventListener('blur', () => held.clear());

function pressedOn(pad: Gamepad): Set<Action> {
  const actions = new Set<Action>();
  for (const [index, action] of Object.entries(BUTTONS)) {
    if (pad.buttons[Number(index)]?.pressed) actions.add(action);
  }
  const [x = 0, y = 0] = pad.axes;
  if (Math.abs(x) > 0.6 && Math.abs(x) >= Math.abs(y)) actions.add(x > 0 ? 'right' : 'left');
  else if (Math.abs(y) > 0.6) actions.add(y > 0 ? 'down' : 'up');
  return actions;
}

/**
 * Listens to the keyboard and the gamepads, both with the same timing. While paused, and until
 * the gamepad is let go afterwards, nothing is reported.
 */
export function useInput(
  onStep: (step: Step) => void,
  paused: boolean,
  /** Takes the characters typed on the keyboard, when there is somewhere to type. */
  onType: ((character: string) => void) | null,
  /** Whether to listen to the gamepads without having the keyboard. */
  inBackground = false,
): void {
  const latest = useRef({ onStep, paused, onType });
  useEffect(() => {
    latest.current = { onStep, paused, onType };
  });

  useEffect(() => {
    const keys = new Repeater();
    const buttons = new Repeater();
    let wasPressed = new Set<Action>();
    let blocked = true;
    let homeAt = 0;
    let frame = 0;
    const step = (action: Action, repeated: boolean, pad: Gamepad | null, double = false): void => {
      inUse = pad;
      latest.current.onStep({ action, repeated, double });
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { onType: type, paused: still } = latest.current;
      if (type && !still && event.key.length === 1) {
        event.preventDefault();
        return type(event.key);
      }
      const action = (type ? TYPING_KEYS : KEYS)[event.key];
      if (!action) return;
      event.preventDefault();
      if (event.repeat || latest.current.paused) return;
      const press = keys.press(action, performance.now());
      if (press) step(action, false, null, press === 'double');
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      for (const map of [KEYS, TYPING_KEYS])
        if (map[event.key]) keys.release(map[event.key], performance.now());
    };
    const onBlur = (): void => keys.clear();

    const poll = (now: number): void => {
      frame = requestAnimationFrame(poll);
      const pads = navigator.getGamepads().filter((pad) => pad !== null);
      const pad = pads.find((p) => pressedOn(p).size > 0) ?? null;
      const pressed = pad ? pressedOn(pad) : new Set<Action>();
      if (!(inBackground || document.hasFocus())) {
        blocked = true;
        keys.clear();
      } else if (pressed.size === 0) blocked = false;
      if (blocked) {
        buttons.clear();
        wasPressed = new Set();
        return;
      }
      if (pressed.has('home') && !wasPressed.has('home')) homeAt = now;
      if (wasPressed.has('home') && !pressed.has('home') && now - homeAt < SHORT) {
        const press = buttons.press('home', now);
        if (press) step('home', false, pads[0] ?? null, press === 'double');
      }
      for (const action of wasPressed) if (!pressed.has(action)) buttons.release(action, now);
      for (const action of pressed) {
        if (action === 'home') continue;
        const press = buttons.press(action, now);
        if (press) step(action, false, pad, press === 'double');
      }
      wasPressed = pressed;
      const fromPad = buttons.tick(now);
      if (fromPad) step(fromPad, true, pad);
      const fromKeys = keys.tick(now);
      if (fromKeys) step(fromKeys, true, null);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    if (!paused) frame = requestAnimationFrame(poll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      cancelAnimationFrame(frame);
    };
  }, [inBackground, paused]);
}

/** Resolves once every key and button is up, so that letting go of one doesn't reach the game. */
export async function released(): Promise<void> {
  const isDown = (): boolean =>
    held.size > 0 ||
    navigator.getGamepads().some((pad) => pad?.buttons.some((button) => button.pressed));
  while (isDown()) await new Promise(requestAnimationFrame);
}

/** Stops the motors that a game left on, as it can't stop them while it is paused. */
export function stopRumble(): void {
  void window.retrostation.tick(0);
  for (const pad of navigator.getGamepads()) void pad?.vibrationActuator?.reset();
}

/** How long after a tick the gamepad is told again to be still, in milliseconds. */
const STILL_AFTER = [60, 200, 500];
let ticks = 0;

/**
 * A short, crisp tick of the light motor, shorter while repeating so that it does not buzz. A
 * gamepad that misses the message to stop keeps rumbling for minutes, so it gets it several times.
 */
async function rumble(pad: Gamepad | null, repeated: boolean): Promise<void> {
  const motor = pad?.vibrationActuator;
  if (!motor) return;
  const mine = ++ticks;
  const length = repeated ? 35 : 70;
  if (/045e/i.test(pad.id) && (await window.retrostation.tick(length))) return;
  const spin = (duration: number, weakMagnitude: number): Promise<unknown> =>
    motor
      .playEffect('dual-rumble', { duration, weakMagnitude, strongMagnitude: 0 })
      .catch(() => {});
  await spin(length, 1);
  for (const wait of STILL_AFTER) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (mine !== ticks) return;
    await spin(10, 0);
  }
}

/** How every move of the focus sounds and feels, across or up and down. */
export function tick(sound: 'move' | 'row', repeated = false): void {
  play(sound, repeated);
  void rumble(inUse, repeated);
}
