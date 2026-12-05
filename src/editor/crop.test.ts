import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampCrop,
  containsPoint,
  cropFromDrag,
  cropHandleAt,
  cropHandlePositions,
  effectiveCrop,
  fullImageBox,
  moveCrop,
  resizeCrop,
  sameBox,
} from './crop.ts';

const image = { width: 800, height: 600 };

test('without a crop the whole image is shown and exported', () => {
  assert.deepEqual(effectiveCrop(image, undefined), { x: 0, y: 0, width: 800, height: 600 });
});

test('a valid crop is the exported rectangle', () => {
  assert.deepEqual(effectiveCrop(image, { x: 10, y: 20, width: 300, height: 200 }), { x: 10, y: 20, width: 300, height: 200 });
});

test('a crop is snapped to whole pixels and clamped to the image', () => {
  assert.deepEqual(clampCrop({ x: -50, y: 10.4, width: 200.2, height: 700 }, image), { x: 0, y: 10, width: 150, height: 590 });
  assert.deepEqual(effectiveCrop(image, { x: 700, y: 500, width: 500, height: 500 }), { x: 700, y: 500, width: 100, height: 100 });
});

test('a crop dragged backwards is normalized', () => {
  assert.deepEqual(clampCrop({ x: 300, y: 200, width: -100, height: -50 }, image), { x: 200, y: 150, width: 100, height: 50 });
});

test('a crop covering the whole image is no crop', () => {
  assert.equal(clampCrop({ x: -10, y: -10, width: 900, height: 900 }, image), undefined);
  assert.equal(clampCrop(fullImageBox(image), image), undefined);
});

test('a crop entirely outside the image or empty falls back to the whole image', () => {
  assert.equal(clampCrop({ x: 900, y: 0, width: 50, height: 50 }, image), undefined);
  assert.equal(clampCrop({ x: 10, y: 10, width: 0.2, height: 50 }, image), undefined);
  assert.deepEqual(effectiveCrop(image, { x: 900, y: 0, width: 50, height: 50 }), fullImageBox(image));
});

test('crop handles sit on the corners and edge midpoints and can be hit', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };
  const positions = Object.fromEntries(cropHandlePositions(crop).map(({ handle, point }) => [handle, point]));
  assert.deepEqual(positions.nw, { x: 100, y: 100 });
  assert.deepEqual(positions.e, { x: 300, y: 150 });
  assert.deepEqual(positions.s, { x: 200, y: 200 });
  assert.equal(cropHandleAt(crop, { x: 302, y: 198 }, 5), 'se');
  assert.equal(cropHandleAt(crop, { x: 200, y: 150 }, 5), undefined);
});

test('resizing a crop moves only the dragged edges, on whole pixels', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };
  assert.deepEqual(resizeCrop(crop, 'se', { x: 400.6, y: 250.2 }, image), { x: 100, y: 100, width: 301, height: 150 });
  assert.deepEqual(resizeCrop(crop, 'n', { x: 999, y: 50 }, image), { x: 100, y: 50, width: 200, height: 150 });
});

test('resizing a crop stops at the image edges and flips past the opposite edge', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };
  assert.deepEqual(resizeCrop(crop, 'nw', { x: -50, y: -50 }, image), { x: 0, y: 0, width: 300, height: 200 });
  assert.deepEqual(resizeCrop(crop, 'w', { x: 350, y: 0 }, image), { x: 300, y: 100, width: 50, height: 100 });
});

test('a crop never collapses below one pixel', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };
  assert.deepEqual(resizeCrop(crop, 'e', { x: 100, y: 0 }, image), { x: 100, y: 100, width: 1, height: 100 });
  const atEdge = { x: 700, y: 500, width: 100, height: 100 };
  assert.deepEqual(resizeCrop(atEdge, 'w', { x: 900, y: 0 }, image), { x: 799, y: 500, width: 1, height: 100 });
});

test('moving a crop keeps its size and stays inside the image', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };
  assert.deepEqual(moveCrop(crop, 50.4, -20.6, image), { x: 150, y: 79, width: 200, height: 100 });
  assert.deepEqual(moveCrop(crop, 1000, 1000, image), { x: 600, y: 500, width: 200, height: 100 });
  assert.deepEqual(moveCrop(crop, -1000, -1000, image), { x: 0, y: 0, width: 200, height: 100 });
});

test('drawing a new crop spans the two points, clamped to the image', () => {
  assert.deepEqual(cropFromDrag({ x: 500, y: 400 }, { x: 100.4, y: 50.6 }, image), { x: 100, y: 51, width: 400, height: 349 });
  assert.deepEqual(cropFromDrag({ x: -20, y: -20 }, { x: 900, y: 700 }, image), fullImageBox(image));
});

test('point containment and box comparison', () => {
  const crop = { x: 10, y: 10, width: 20, height: 20 };
  assert.ok(containsPoint(crop, { x: 10, y: 30 }));
  assert.ok(!containsPoint(crop, { x: 9, y: 20 }));
  assert.ok(sameBox(crop, { ...crop }));
  assert.ok(!sameBox(crop, { ...crop, width: 21 }));
  assert.ok(sameBox(undefined, undefined));
  assert.ok(!sameBox(crop, undefined));
});
