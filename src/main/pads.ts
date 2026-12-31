import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The shortcuts of RetroArch, which can use up buttons that a game needs. */
const SHORTCUT =
  /^\s*input_(enable_hotkey|menu_toggle|exit_emulator|save_state|load_state|pause_toggle|disk_\w+)_btn\s*=/;

/**
 * Removes the shortcuts from RetroArch's settings for a gamepad, so that every button is the
 * game's. Where RetroStation doesn't see the home button during a game, Select and the top button
 * open the pause menu, and Select is left for that.
 */
export function gameButtons(settings: string, seesHome: boolean): string {
  const lines = settings.split(/\r?\n/);
  const number = (button: string): string | undefined =>
    new RegExp(`^\\s*input_${button}_btn\\s*=\\s*"?([^"\\s]+)"?`, 'm').exec(settings)?.[1];
  const select = number('select') ?? number('enable_hotkey');
  const kept = lines.filter((line) => !SHORTCUT.test(line) && !/^\s*input_select_btn/.test(line));
  if (!select) return kept.join('\n');
  const top = number('x');
  const added = seesHome
    ? [`input_select_btn = "${select}"`]
    : [
        `input_enable_hotkey_btn = "${select}"`,
        ...(top ? [`input_pause_toggle_btn = "${top}"`] : []),
      ];
  return `${[...kept, ...added].join('\n').replace(/\n{2,}/g, '\n')}\n`;
}

/** What Linux says about a gamepad. */
export interface Pad {
  name: string;
  vendor: number;
  product: number;
  /** The codes of its buttons and of its axes, in order. */
  keys: number[];
  axes: number[];
}

/** The codes that Linux gives to the buttons of every gamepad, by their names in RetroArch. */
const KEYS: Record<string, number> = {
  b: 304,
  a: 305,
  y: 307,
  x: 308,
  l: 310,
  r: 311,
  select: 314,
  start: 315,
  l3: 317,
  r3: 318,
};
const DPAD: Record<string, number> = { up: 544, down: 545, left: 546, right: 547 };
const [FIRST_KEY, L2, R2] = [256, 312, 313];
const [X, Y, Z, RX, RY, RZ, GAS, BRAKE, HAT] = [0, 1, 2, 3, 4, 5, 9, 10, 16];
/** Sony and Nintendo, where Linux names the top and the left buttons the other way around. */
const SWAPPED = [0x054c, 0x057e];
const MICROSOFT = 0x045e;

/** The positions of the bits that are on in a list of hexadecimal words, the last one first. */
export const bitsOf = (words: string): number[] =>
  words
    .trim()
    .split(/\s+/)
    .reverse()
    .flatMap((word, i) =>
      [...Array(64).keys()]
        .filter((bit) => (BigInt(`0x${word}`) >> BigInt(bit)) & 1n)
        .map((bit) => i * 64 + bit),
    );

/** The settings of RetroArch for a gamepad, or null when it isn't one that Linux understands. */
export function layoutOf(
  { name, vendor, product, keys, axes }: Pad,
  seesHome: boolean,
): string | null {
  const buttons = keys.filter((key) => key >= FIRST_KEY);
  const sticks = axes.filter((axis) => axis < HAT);
  if (!buttons.includes(KEYS.b) || !buttons.includes(KEYS.start)) return null;
  const lines = [
    'input_driver = "udev"',
    `input_device = "${name}"`,
    `input_vendor_id = "${vendor}"`,
    `input_product_id = "${product}"`,
  ];
  const press = (button: string, key: number): void => {
    if (buttons.includes(key)) lines.push(`input_${button}_btn = "${buttons.indexOf(key)}"`);
  };
  const push = (trigger: string, axis: number): void => {
    lines.push(`input_${trigger}_axis = "+${sticks.indexOf(axis)}"`);
  };
  const tilt = (stick: string, axis: number): void => {
    const index = sticks.indexOf(axis);
    if (index < 0) return;
    lines.push(`input_${stick}_plus_axis = "+${index}"`, `input_${stick}_minus_axis = "-${index}"`);
  };
  const codes = SWAPPED.includes(vendor) ? { ...KEYS, x: KEYS.y, y: KEYS.x } : KEYS;
  for (const [button, key] of Object.entries(codes)) press(button, key);
  if (axes.includes(HAT)) {
    for (const way of Object.keys(DPAD)) lines.push(`input_${way}_btn = "h0${way}"`);
  } else for (const [way, key] of Object.entries(DPAD)) press(way, key);
  tilt('l_x', X);
  tilt('l_y', Y);
  const two = sticks.includes(RX) && sticks.includes(RY);
  tilt('r_x', two ? RX : Z);
  tilt('r_y', two ? RY : RZ);
  const [left, right] = sticks.includes(GAS) ? [BRAKE, GAS] : [Z, RZ];
  if (sticks.includes(left) && sticks.includes(right) && (two || left === BRAKE)) {
    push('l2', left);
    push('r2', right);
  } else {
    press('l2', L2);
    press('r2', R2);
  }
  return gameButtons(`${lines.join('\n')}\n`, seesHome);
}

const INPUTS = '/sys/class/input';

/** The gamepads that are connected, on Linux. */
async function connected(): Promise<Pad[]> {
  const names = (await readdir(INPUTS)).filter((name) => /^js\d+$/.test(name));
  return Promise.all(
    names.map(async (js) => {
      const read = (file: string): Promise<string> =>
        readFile(join(INPUTS, js, 'device', file), 'utf8');
      const [name, vendor, product, keys, axes] = await Promise.all(
        ['name', 'id/vendor', 'id/product', 'capabilities/key', 'capabilities/abs'].map(read),
      );
      return {
        name: name.trim(),
        vendor: parseInt(vendor, 16),
        product: parseInt(product, 16),
        keys: bitsOf(keys),
        axes: bitsOf(axes),
      };
    }),
  );
}

/**
 * Tells RetroArch the buttons of the connected gamepads that it doesn't know, from the names that
 * Linux gives them. The Microsoft ones are always told, as its list has them for other drivers.
 */
export async function describePads(dir: string, seesHome: boolean): Promise<void> {
  const pads = (await connected()).map((pad) => ({ pad, layout: layoutOf(pad, seesHome) }));
  const files = await Promise.all(
    (await readdir(dir)).map(async (file) => {
      const path = join(dir, file);
      const before = await readFile(path, 'utf8');
      const text = gameButtons(before, seesHome);
      if (text !== before) await writeFile(path, text);
      const id = (kind: string): number =>
        Number(new RegExp(`^\\s*input_${kind}_id\\s*=\\s*"?(\\d+)`, 'm').exec(text)?.[1]);
      return { path, text, vendor: id('vendor'), product: id('product') };
    }),
  );
  for (const { pad, layout } of pads) {
    const { vendor, product } = pad;
    const same = files.filter((file) => file.vendor === vendor && file.product === product);
    if (!layout || (same.length > 0 && vendor !== MICROSOFT)) continue;
    const own = join(dir, `RetroStation_${vendor}_${product}.cfg`);
    for (const { path } of same) if (path !== own) await rm(path, { force: true });
    if (same.find(({ path }) => path === own)?.text !== layout) await writeFile(own, layout);
  }
}
