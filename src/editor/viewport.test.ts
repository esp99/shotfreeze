import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  fitViewport,
  fitViewportToRegion,
  imageToScreen,
  panBy,
  screenToImage,
  steppedZoom,
  viewportAtZoom,
  viewportAtZoomOnRegion,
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

test('fitting a region (the cropped area) centres that region, not the whole image', () => {
  const region = { x: 1000, y: 500, width: 400, height: 300 };
  const view = { width: 832, height: 632 }; // 800 x 600 inside the 16 px margins
  const viewport = fitViewportToRegion(region, view, 1);
  assert.equal(viewport.scale, 1); // a small region is not enlarged past 100%
  const topLeft = imageToScreen(viewport, { x: 1000, y: 500 });
  const bottomRight = imageToScreen(viewport, { x: 1400, y: 800 });
  assert.deepEqual(topLeft, { x: 216, y: 166 });
  assert.deepEqual(bottomRight, { x: 616, y: 466 });

  const large = { x: 100, y: 0, width: 1600, height: 600 };
  const shrunk = fitViewportToRegion(large, view, 1);
  close(shrunk.scale, 0.5);
  assert.deepEqual(imageToScreen(shrunk, { x: 100, y: 0 }), { x: 16, y: 166 });
});

test('100% on a region centres it at one image pixel per device pixel', () => {
  const region = { x: 200, y: 100, width: 100, height: 60 };
  const viewport = viewportAtZoomOnRegion(region, { width: 1000, height: 500 }, 2, 1);
  close(viewport.scale, 0.5);
  const centre = imageToScreen(viewport, { x: 250, y: 130 });
  assert.deepEqual(centre, { x: 500, y: 250 });
});

test('panning moves the offset', () => {
  assert.deepEqual(panBy({ scale: 2, offsetX: 1, offsetY: 1 }, 5, -3), { scale: 2, offsetX: 6, offsetY: -2 });
});
