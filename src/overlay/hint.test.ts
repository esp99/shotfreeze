import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choiceFromStart, withPick } from './bar.ts';
import { hintText } from './hint.ts';

const area = choiceFromStart('any');
const opened = choiceFromStart('scrolling');
const video = choiceFromStart('recording');

test('scrolling mode says that it goes down from what is visible', () => {
  assert.match(hintText({ step: 'choosing', choice: opened }), /down from what you see now/);
});

test('Esc goes back to the normal capture, or cancels when the overlay was opened as Scrolling', () => {
  assert.match(hintText({ step: 'choosing', choice: withPick(area, 'scrolling') }), /Esc to go back$/);
  assert.match(hintText({ step: 'choosing', choice: withPick(choiceFromStart('window'), 'scrolling') }), /Esc to go back$/);
  assert.match(hintText({ step: 'choosing', choice: opened }), /Esc to cancel$/);
});

test('an adjustable selection says what Enter does in each mode', () => {
  assert.match(hintText({ step: 'adjusting', choice: opened }), /Enter to start scrolling/);
  assert.match(hintText({ step: 'adjusting', choice: area }), /Enter to capture/);
  assert.match(hintText({ step: 'adjusting', choice: video }), /Enter to start recording/);
});

test('the Window type offers no drag, and a drag hides the hint', () => {
  assert.doesNotMatch(hintText({ step: 'choosing', choice: choiceFromStart('window') }), /[Dd]rag/);
  assert.equal(hintText({ step: 'dragging', choice: area }), '');
});

test('a video is recorded, and has no controls to pick', () => {
  assert.match(hintText({ step: 'choosing', choice: video }), /area to record/);
  assert.doesNotMatch(hintText({ step: 'choosing', choice: video }), /Ctrl|capture/);
});
