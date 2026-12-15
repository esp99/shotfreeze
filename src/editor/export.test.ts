import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportArea, scaledSize } from './export.ts';

const image = { width: 800, height: 600 };

test('without a crop the whole original is exported at its own size', () => {
  assert.deepEqual(exportArea(image), { x: 0, y: 0, width: 800, height: 600 });
});

test('a whole-pixel crop is exported exactly', () => {
  assert.deepEqual(exportArea(image, { x: 100, y: 50, width: 200, height: 120 }), { x: 100, y: 50, width: 200, height: 120 });
});

test('fractional crop edges snap outwards to whole pixels', () => {
  assert.deepEqual(exportArea(image, { x: 10.4, y: 20.6, width: 99.2, height: 50 }), { x: 10, y: 20, width: 100, height: 51 });
});

test('a crop drawn backwards is normalized', () => {
  assert.deepEqual(exportArea(image, { x: 300, y: 200, width: -100, height: -50 }), { x: 200, y: 150, width: 100, height: 50 });
});

test('a crop reaching past the image is clamped to it', () => {
  assert.deepEqual(exportArea(image, { x: -20, y: 500, width: 100, height: 300 }), { x: 0, y: 500, width: 80, height: 100 });
});

test('an empty crop or one outside the image falls back to the whole image', () => {
  const whole = { x: 0, y: 0, width: 800, height: 600 };
  assert.deepEqual(exportArea(image, { x: 10, y: 10, width: 0, height: 50 }), whole);
  assert.deepEqual(exportArea(image, { x: 900, y: 10, width: 50, height: 50 }), whole);
  assert.deepEqual(exportArea(image, { x: Number.NaN, y: 0, width: 10, height: 10 }), whole);
});

test('thumbnails are scaled down to the longest side, keeping their shape, never up', () => {
  assert.deepEqual(scaledSize({ width: 1920, height: 1080 }, 480), { width: 480, height: 270 });
  assert.deepEqual(scaledSize({ width: 300, height: 5000 }, 480), { width: 29, height: 480 });
  assert.deepEqual(scaledSize({ width: 200, height: 100 }, 480), { width: 200, height: 100 });
  assert.deepEqual(scaledSize({ width: 5000, height: 2 }, 480), { width: 480, height: 1 });
});
