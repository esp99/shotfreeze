import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  fitViewport,
  imageToScreen,
  panBy,
  screenToImage,
  steppedZoom,
  viewportAtZoom,
  zoomAt,
  zoomLevel,
} from './viewport.ts';

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('screen and image coordinates convert both ways', () => {
  const viewport = { scale: 0.5, offsetX: 10, offsetY: 20 };
  assert.deepEqual(imageToScreen(viewport, { x: 100, y: 40 }), { x: 60, y: 40 });
  assert.deepEqual(screenToImage(viewport, { x: 60, y: 40 }), { x: 100, y: 40 });
});

test('fit shrinks large images and centres them', () => {
  const viewport = fitViewport({ width: 4000, height: 1000 }, { width: 1032, height: 800 }, 1);
  close(viewport.scale, 0.25);
  assert.equal(viewport.offsetX, 16);
  assert.equal(viewport.offsetY, 275);
});

test('fit never enlarges past 100% on a scaled display', () => {
  // On a 150% display, 100% is 1/1.5 CSS pixels per image pixel.
  const viewport = fitViewport({ width: 200, height: 100 }, { width: 1000, height: 800 }, 1.5);
  close(viewport.scale, 1 / 1.5);
  close(zoomLevel(viewport, 1.5), 1);
});

test('100% maps one image pixel to one device pixel', () => {
  const viewport = viewportAtZoom({ width: 300, height: 300 }, { width: 600, height: 600 }, 2, 1);
  close(viewport.scale * 2, 1);
});

test('zooming keeps the point under the mouse in place', () => {
  const viewport = { scale: 0.5, offsetX: 10, offsetY: 20 };
  const anchor = { x: 123, y: 77 };
  const before = screenToImage(viewport, anchor);
  const zoomed = zoomAt(viewport, 1, 4, anchor);
  close(zoomed.scale, 4);
  const after = screenToImage(zoomed, anchor);
  close(after.x, before.x);
  close(after.y, before.y);
});

test('zoom is limited', () => {
  close(zoomAt({ scale: 1, offsetX: 0, offsetY: 0 }, 1, 1000, { x: 0, y: 0 }).scale, MAX_ZOOM);
  close(zoomAt({ scale: 1, offsetX: 0, offsetY: 0 }, 2, 0, { x: 0, y: 0 }).scale, MIN_ZOOM / 2);
});

test('zoom steps go to the next level', () => {
  assert.equal(steppedZoom(1, 1), 1.5);
  assert.equal(steppedZoom(1, -1), 0.75);
  assert.equal(steppedZoom(0.8, -1), 0.75);
  assert.equal(steppedZoom(0.8, 1), 1);
  assert.equal(steppedZoom(MAX_ZOOM, 1), MAX_ZOOM);
  assert.equal(steppedZoom(MIN_ZOOM, -1), MIN_ZOOM);
});

test('panning moves the offset', () => {
  assert.deepEqual(panBy({ scale: 2, offsetX: 1, offsetY: 1 }, 5, -3), { scale: 2, offsetX: 6, offsetY: -2 });
});
