import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundaryAtPosition, everything, fitted, formatFrameTime, frameAt, frameAtPosition, frameCount, isTrimmed, playFrom,
  positionOf, seekTime, withLast, withStart,
} from './trim.ts';

test('every frame is found again at the time used to seek to it', () => {
  for (let frame = 0; frame < 5000; frame++) assert.equal(frameAt(seekTime(frame), 5000), frame);
});

test('times map to frames, also at frame boundaries and past the end', () => {
  assert.equal(frameCount(12.0747), 362);
  assert.equal(frameCount(0), 1);
  assert.equal(frameAt(0.1, 362), 3);
  assert.equal(frameAt(99, 362), 361);
});

test('the start and the last frame stay in order and inside the recording', () => {
  const trim = { start: 10, end: 50 };
  assert.deepEqual(withStart(trim, 20), { start: 20, end: 50 });
  assert.deepEqual(withStart(trim, 80), { start: 49, end: 50 });
  assert.deepEqual(withStart(trim, -5), { start: 0, end: 50 });
  assert.deepEqual(withLast(trim, 30, 100), { start: 10, end: 31 });
  assert.deepEqual(withLast(trim, 3, 100), { start: 10, end: 11 });
  assert.deepEqual(withLast(trim, 500, 100), { start: 10, end: 100 });
});

test('a stored trim is made to fit', () => {
  assert.deepEqual(fitted(null, 100), everything(100));
  assert.deepEqual(fitted({ start: 10, end: 400 }, 100), { start: 10, end: 100 });
  assert.deepEqual(fitted({ start: 400, end: 500 }, 100), { start: 99, end: 100 });
  assert.equal(isTrimmed(everything(100), 100), false);
  assert.equal(isTrimmed({ start: 0, end: 99 }, 100), true);
});

test('Play starts over at the end and outside the kept part', () => {
  const trim = { start: 10, end: 50 };
  assert.equal(playFrom(20, trim), 20);
  assert.equal(playFrom(49, trim), 10);
  assert.equal(playFrom(3, trim), 10);
  assert.equal(playFrom(70, trim), 10);
});

test('the timeline and the frames agree', () => {
  assert.equal(positionOf(50, 100), 0.5);
  assert.equal(frameAtPosition(0.505, 100), 50);
  assert.equal(frameAtPosition(1, 100), 99);
  assert.equal(boundaryAtPosition(0.507, 100), 51);
  assert.equal(boundaryAtPosition(1.2, 100), 100);
});

test('frame times are exact enough to tell frames apart', () => {
  assert.equal(formatFrameTime(0), '0:00.00');
  assert.equal(formatFrameTime(1), '0:00.03');
  assert.equal(formatFrameTime(1875), '1:02.50');
  assert.equal(formatFrameTime(30 * 3600), '1:00:00.00');
});
