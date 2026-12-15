import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clipSelection,
  desktopPixelAt,
  handleAt,
  moved,
  rectFromSelection,
  resized,
  selectionBetween,
  type DesktopRect,
} from './selection.ts';

// Like the owner's desk: a 150% monitor left of the 100% primary one.
const left: DesktopRect = { x: -1920, y: 0, width: 1920, height: 1080 };
const primary: DesktopRect = { x: 0, y: 0, width: 1920, height: 1080 };
const desktop: DesktopRect = { x: -1920, y: 0, width: 3840, height: 1080 };

test('every physical pixel of a scaled monitor maps back to itself', () => {
  for (const scale of [1, 1.25, 1.5, 1.75, 2.25]) {
    for (let x = 0; x < left.width; x++) {
      assert.equal(desktopPixelAt(x / scale, 0, left, scale).x, left.x + x, `pixel ${x} at ${scale}`);
    }
  }
});

test('positions outside the page land on the neighbouring monitor', () => {
  // 100 physical pixels past the right edge of the 150% monitor.
  assert.deepEqual(desktopPixelAt(2020 / 1.5, 300 / 1.5, left, 1.5), { x: 100, y: 300 });
  // 250 physical pixels left of the primary monitor.
  assert.deepEqual(desktopPixelAt(-250, 10, primary, 1), { x: -250, y: 10 });
});

test('a drag across the seam gives one rectangle, whichever way it goes', () => {
  const expected = { x: -300, y: 200, width: 701, height: 301 };
  assert.deepEqual(rectFromSelection(selectionBetween({ x: -300, y: 200 }, { x: 400, y: 500 })), expected);
  assert.deepEqual(rectFromSelection(selectionBetween({ x: 400, y: 500 }, { x: -300, y: 200 })), expected);
});

test('moving keeps the size and stops at the desktop edge, not the monitor edge', () => {
  const s = { left: -300, top: 200, right: 400, bottom: 500 };
  assert.deepEqual(moved(s, 1000, 0, desktop), { left: 700, top: 200, right: 1400, bottom: 500 });
  assert.deepEqual(moved(s, 5000, -5000, desktop), { left: 1219, top: 0, right: 1919, bottom: 300 });
});

test('resizing can pull an edge onto the other monitor and never turns inside out', () => {
  const s = { left: 100, top: 200, right: 400, bottom: 500 };
  assert.equal(resized(s, 'w', { x: -700, y: 0 }, desktop).left, -700);
  assert.deepEqual(resized(s, 'se', { x: 0, y: 0 }, desktop), { left: 100, top: 200, right: 100, bottom: 200 });
  assert.equal(resized(s, 'e', { x: 9999, y: 0 }, desktop).right, 1919);
});

test('clipping tells whether a monitor shows any of the selection', () => {
  const s = { left: -10, top: 0, right: 5, bottom: 5 };
  assert.deepEqual(clipSelection(s, left), { left: -10, top: 0, right: -1, bottom: 5 });
  assert.equal(clipSelection({ ...s, left: 0 }, left), null);
});

test('handles are found within reach only', () => {
  const s = { left: 100, top: 100, right: 299, bottom: 199 };
  assert.equal(handleAt(s, { x: 305, y: 195 }, 8), 'se');
  assert.equal(handleAt(s, { x: 200, y: 150 }, 8), null);
});
