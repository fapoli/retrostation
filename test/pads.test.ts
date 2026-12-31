import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bitsOf, gameButtons, layoutOf } from '../src/main/pads.ts';

const settings = [
  'input_device = "Xbox Wireless Controller"',
  'input_x_btn = "4"',
  'input_l_btn = "6"',
  'input_select_btn = "10"',
  'input_start_btn = "11"',
  'input_menu_toggle_btn = "12"',
].join('\r\n');

test('every button is left for the game when the home button opens the menu', () => {
  const text = gameButtons(settings, true);
  assert.match(text, /^input_select_btn = "10"$/m);
  assert.match(text, /^input_start_btn = "11"$/m);
  assert.doesNotMatch(text, /hotkey|toggle|exit|state|disk/);
  assert.equal(gameButtons(text, true), text);
});

test('without the home button, Select only opens the menu', () => {
  const text = gameButtons(settings, false);
  assert.match(text, /^input_enable_hotkey_btn = "10"$/m);
  assert.match(text, /^input_pause_toggle_btn = "4"$/m);
  assert.doesNotMatch(text, /select|menu|exit|state|disk/);
});

test('a gamepad that had the old shortcuts gets its Select back', () => {
  const old = 'input_x_btn = "4"\ninput_enable_hotkey_btn = "9"\ninput_exit_emulator_btn = "10"\n';
  assert.equal(gameButtons(old, true), 'input_x_btn = "4"\ninput_select_btn = "9"\n');
});

test('a gamepad without Select is left as it is', () => {
  assert.equal(gameButtons('input_a_btn = "1"\n', true), 'input_a_btn = "1"\n');
});

const keys = bitsOf('7fff000000000000 0 100040000000 0 0');
const xbox = { name: 'Xbox Wireless Controller', vendor: 0x045e, product: 0x02fd, keys };

test('the buttons of a gamepad are told to RetroArch by the names that Linux gives them', () => {
  assert.equal(keys.length, 17);
  const layout = layoutOf({ ...xbox, axes: bitsOf('30627') }, true)!.split('\n');
  for (const line of [
    'input_b_btn = "0"',
    'input_a_btn = "1"',
    'input_y_btn = "3"',
    'input_x_btn = "4"',
    'input_l_btn = "6"',
    'input_start_btn = "11"',
    'input_up_btn = "h0up"',
    'input_l2_axis = "+5"',
    'input_r2_axis = "+4"',
    'input_r_x_plus_axis = "+2"',
    'input_r_y_minus_axis = "-3"',
    'input_select_btn = "10"',
  ])
    assert.ok(layout.includes(line), line);
});

test('the triggers and the right stick are told apart when both use the same axes', () => {
  const layout = layoutOf({ ...xbox, axes: [0, 1, 2, 3, 4, 5, 16, 17] }, true)!;
  assert.match(layout, /input_l2_axis = "\+2"/);
  assert.match(layout, /input_r2_axis = "\+5"/);
  assert.match(layout, /input_r_x_plus_axis = "\+3"/);
});

test('a device without the buttons of a gamepad gets no layout', () => {
  assert.equal(layoutOf({ ...xbox, keys: [288, 289], axes: [0, 1] }, true), null);
});
