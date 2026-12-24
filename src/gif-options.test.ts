import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CHOICE, FRAME_RATES, readChoice, rustOptions, WIDTHS } from './gif-options.ts';

test('the last choice is remembered', () => {
  const choice = { framesPerSecond: 15, maxWidth: 0 };
  assert.deepEqual(readChoice(JSON.stringify(choice)), choice);
});

test('missing, damaged, or unknown choices become the default', () => {
  for (const stored of [null, '', '{', 'null', '7', '{"framesPerSecond":"10"}', '{"framesPerSecond":99,"maxWidth":-1}']) {
    assert.deepEqual(readChoice(stored), DEFAULT_CHOICE);
  }
  assert.ok(FRAME_RATES.includes(DEFAULT_CHOICE.framesPerSecond) && WIDTHS.includes(DEFAULT_CHOICE.maxWidth));
});

test('every frame rate spreads the pictures evenly', () => {
  assert.ok(FRAME_RATES.every((rate) => 30 % rate === 0));
});

test('"As recorded" sends no width', () => {
  assert.deepEqual(rustOptions({ framesPerSecond: 5, maxWidth: 0 }), { framesPerSecond: 5, maxWidth: null });
  assert.equal(rustOptions(DEFAULT_CHOICE).maxWidth, 800);
});
