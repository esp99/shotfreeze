import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hintText } from './hint.ts';

test('scrolling mode says that it goes down from what is visible', () => {
  assert.match(hintText({ step: 'choosing', scrolling: true, start: 'any' }), /down from what you see now/);
});

test('Esc goes back to the normal capture, or cancels when the overlay was opened as Scrolling', () => {
  assert.match(hintText({ step: 'choosing', scrolling: true, start: 'any' }), /Esc to go back$/);
  assert.match(hintText({ step: 'choosing', scrolling: true, start: 'window' }), /Esc to go back$/);
  assert.match(hintText({ step: 'choosing', scrolling: true, start: 'scrolling' }), /Esc to cancel$/);
});

test('an adjustable selection says what Enter does in each mode', () => {
  assert.match(hintText({ step: 'adjusting', scrolling: true, start: 'any' }), /Enter to start scrolling/);
  assert.match(hintText({ step: 'adjusting', scrolling: false, start: 'any' }), /Enter to capture · S scrolling/);
});

test('the Window type offers no drag, and a drag hides the hint', () => {
  assert.doesNotMatch(hintText({ step: 'choosing', scrolling: false, start: 'window' }), /[Dd]rag/);
  assert.equal(hintText({ step: 'dragging', scrolling: true, start: 'any' }), '');
});

test('recording mode offers what can be recorded, and no other kind of capture', () => {
  const choosing = hintText({ step: 'choosing', scrolling: false, start: 'recording' });
  assert.match(choosing, /Record a video .* F this whole monitor/);
  assert.doesNotMatch(choosing, /scrolling|all monitors/);
  assert.match(hintText({ step: 'adjusting', scrolling: false, start: 'recording' }), /Enter to start recording/);
});
