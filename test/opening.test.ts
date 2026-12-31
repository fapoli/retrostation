import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Opening } from '../src/main/opening.ts';

const after = (...answers: string[]): Opening => {
  const opening = new Opening();
  for (const answer of answers) opening.hear(`GET_STATUS ${answer}`);
  return opening;
};
const EMPTY = Array<string>(5).fill('CONTENTLESS');

test('a game that RetroArch could not open is noticed once it is sure', () => {
  assert.equal(after(...EMPTY.slice(1)).failed, false);
  assert.equal(after(...EMPTY).failed, true);
});

test('a game that started never counts as one that could not open', () => {
  const opening = after('CONTENTLESS', 'PLAYING psp,Patapon,crc32=0', ...EMPTY);
  assert.deepEqual([opening.started, opening.failed], [true, false]);
  assert.equal(after('PAUSED psp,Patapon,crc32=0').started, true);
});
