import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barContent, sameButtons, type ScrollStatus } from './scroll-status.ts';

const at = (phase: ScrollStatus['phase']) => barContent({ phase, width: 800, height: 5000 });

test('scrolling and paused keep the same buttons, so a click in between is not lost', () => {
  assert.ok(sameButtons(at('scrolling').buttons, at('paused').buttons));
  for (const phase of ['manualLost', 'manualAbove', 'manualUnknown'] as const) {
    assert.ok(sameButtons(at('manual').buttons, at(phase).buttons), phase);
  }
});

test('other changes of phase do change the buttons', () => {
  assert.ok(!sameButtons(at('scrolling').buttons, at('stuck').buttons));
  assert.ok(!sameButtons(at('stuck').buttons, at('manual').buttons));
  assert.ok(!sameButtons(at('manual').buttons, at('saving').buttons));
  assert.ok(!sameButtons(at('scrolling').buttons, at('manual').buttons), 'Stop and Done differ');
});

test('while scrolling by hand the bar names the way back, unless it is not known', () => {
  assert.match(at('manualLost').text, /scroll back up/);
  assert.match(at('manualAbove').text, /scroll down/i);
  assert.doesNotMatch(at('manualUnknown').text, /\b(up|down)\b/);
});

test('every phase except saving can be cancelled, and progress shows the size', () => {
  for (const phase of ['scrolling', 'paused', 'stuck', 'manual', 'manualLost', 'manualAbove', 'manualUnknown'] as const) {
    assert.ok(at(phase).buttons.some((button) => button.action === 'cancel'), phase);
  }
  // "Paused" has no room for the size next to what to do.
  for (const phase of ['scrolling', 'manual', 'manualLost', 'manualAbove', 'manualUnknown', 'saving'] as const) {
    assert.match(at(phase).text, /800 × 5000 px/);
  }
});

test('when the place is lost the bar offers the same choices as when nothing scrolled', () => {
  assert.deepEqual(at('lost').buttons.map((button) => button.label), ['Scroll by hand', 'Save as is', 'Cancel']);
  assert.ok(sameButtons(at('lost').buttons, at('stuck').buttons));
  assert.notEqual(at('lost').text, at('stuck').text);
});

test('the height limit says that the rest is missing', () => {
  assert.match(at('limitReached').text, /the rest is not in the image/);
});

test('a failure shows its reason and can be closed', () => {
  const content = barContent({ phase: 'failed', width: 0, height: 0, error: 'The monitor is gone' });
  assert.match(content.text, /The monitor is gone/);
  assert.deepEqual(content.buttons.map((button) => button.label), ['Close']);
});
