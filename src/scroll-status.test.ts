import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barContent, sameButtons, type ScrollStatus } from './scroll-status.ts';

const at = (phase: ScrollStatus['phase']) => barContent({ phase, width: 800, height: 5000 });

test('scrolling and paused keep the same buttons, so a click in between is not lost', () => {
  assert.ok(sameButtons(at('scrolling').buttons, at('paused').buttons));
  assert.ok(sameButtons(at('manual').buttons, at('manualLost').buttons));
});

test('other changes of phase do change the buttons', () => {
  assert.ok(!sameButtons(at('scrolling').buttons, at('stuck').buttons));
  assert.ok(!sameButtons(at('stuck').buttons, at('manual').buttons));
  assert.ok(!sameButtons(at('manual').buttons, at('saving').buttons));
  assert.ok(!sameButtons(at('scrolling').buttons, at('manual').buttons), 'Stop and Done differ');
});

test('a lost place names no direction, because the user can be above or below it', () => {
  assert.doesNotMatch(at('manualLost').text, /\b(up|down)\b/);
});

test('every phase except saving can be cancelled, and progress shows the size', () => {
  for (const phase of ['scrolling', 'paused', 'stuck', 'manual', 'manualLost'] as const) {
    assert.ok(at(phase).buttons.some((button) => button.action === 'cancel'), phase);
  }
  // "Paused" has no room for the size next to what to do.
  for (const phase of ['scrolling', 'manual', 'manualLost', 'saving'] as const) {
    assert.match(at(phase).text, /800 × 5000 px/);
  }
});
