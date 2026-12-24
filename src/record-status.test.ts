import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barContent, sameButtons, type SourceState } from './record-status.ts';

test('the countdown offers the sound switch until the encoder opens', () => {
  const early = barContent({ phase: 'countdown', secondsLeft: 3, sound: false, microphone: true, soundLocked: false });
  assert.equal(early.text, 'Recording starts in 3');
  assert.deepEqual([early.buttons[0].label, early.buttons[0].action, early.buttons[0].disabled], ['Sound: off', 'soundOn', false]);
  const late = barContent({ phase: 'countdown', secondsLeft: 1, sound: true, microphone: true, soundLocked: true });
  assert.deepEqual([late.buttons[0].label, late.buttons[0].disabled], ['Sound: on', true]);
  assert.deepEqual([early.buttons[1].label, early.buttons[1].action], ['Mic: on', 'microphoneOff']);
  assert.equal(late.buttons[1].disabled, true);
  assert.equal(late.live, false);
});

const withSound = (computer: SourceState, microphone: SourceState = 'off') =>
  barContent({ phase: 'recording', seconds: 83, sound: { computer, microphone }, note: null });

test('a recording shows its time, its sound, Stop and Cancel', () => {
  const content = withSound('on');
  assert.equal(content.text, '1:23 · with sound');
  assert.deepEqual(content.buttons.map((button) => button.action), ['stop', 'cancel']);
  assert.equal(content.live, true);
});

test('the bar names what is recorded', () => {
  assert.equal(withSound('off').text, '1:23 · no sound');
  assert.equal(withSound('off', 'on').text, '1:23 · with microphone');
  assert.equal(withSound('on', 'on').text, '1:23 · with sound and microphone');
  assert.ok(!withSound('on', 'on').warning && !withSound('off').warning);
});

test('sound that stopped or is missing is no longer called recorded', () => {
  assert.equal(withSound('stopped').text, '1:23 · sound has stopped');
  assert.equal(withSound('stopped', 'on').text, '1:23 · with microphone, sound has stopped');
  assert.equal(withSound('on', 'missing').text, '1:23 · with sound, no microphone');
  assert.equal(withSound('stopped', 'stopped').text, '1:23 · sound has stopped, microphone has stopped');
  for (const content of [withSound('stopped'), withSound('off', 'stopped'), withSound('off', 'missing')]) assert.ok(content.warning);
});

test('a note takes the place of the time', () => {
  assert.equal(barContent({ phase: 'recording', seconds: 1, sound: { computer: 'off', microphone: 'off' }, note: 'Stop first' }).text, 'Stop first');
});

test('buttons are only replaced when they change', () => {
  const at = (seconds: number) => barContent({ phase: 'recording', seconds, sound: { computer: 'off', microphone: 'off' }, note: null }).buttons;
  assert.ok(sameButtons(at(1), at(2)));
  assert.ok(!sameButtons(at(1), barContent({ phase: 'saving' }).buttons));
});
