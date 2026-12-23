import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barContent, sameButtons } from './record-status.ts';

test('the countdown offers the sound switch until the encoder opens', () => {
  const early = barContent({ phase: 'countdown', secondsLeft: 3, sound: false, soundLocked: false });
  assert.equal(early.text, 'Recording starts in 3');
  assert.deepEqual([early.buttons[0].label, early.buttons[0].action, early.buttons[0].disabled], ['Sound: off', 'soundOn', false]);
  const late = barContent({ phase: 'countdown', secondsLeft: 1, sound: true, soundLocked: true });
  assert.deepEqual([late.buttons[0].label, late.buttons[0].disabled], ['Sound: on', true]);
  assert.equal(late.live, false);
});

test('a recording shows its time, its sound, Stop and Cancel', () => {
  const content = barContent({ phase: 'recording', seconds: 83, sound: true, note: null });
  assert.equal(content.text, '1:23 · with sound');
  assert.deepEqual(content.buttons.map((button) => button.action), ['stop', 'cancel']);
  assert.equal(content.live, true);
});

test('a note takes the place of the time', () => {
  assert.equal(barContent({ phase: 'recording', seconds: 1, sound: false, note: 'Stop first' }).text, 'Stop first');
});

test('buttons are only replaced when they change', () => {
  const at = (seconds: number) => barContent({ phase: 'recording', seconds, sound: false, note: null }).buttons;
  assert.ok(sameButtons(at(1), at(2)));
  assert.ok(!sameButtons(at(1), barContent({ phase: 'saving' }).buttons));
});
