import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  barItems,
  choiceFromStart,
  monitorWithMostOf,
  needsOneMonitor,
  startFromChoice,
  withoutScrolling,
  withPick,
  withVideo,
  type OverlayStart,
} from './bar.ts';

const silent = { computer: false, microphone: false };
const printScreen = choiceFromStart('any');
const visible = (choice: Parameters<typeof barItems>[0]) =>
  Object.entries(barItems(choice, silent)).filter(([, item]) => item.visible).map(([action]) => action);

test('Print Screen starts as a screenshot of an area', () => {
  const items = barItems(printScreen, silent);
  assert.equal(items.screenshot.pressed, true);
  assert.equal(items.any.pressed, true);
  assert.equal(items.video.pressed, false);
  assert.ok(!visible(printScreen).includes('sound') && !visible(printScreen).includes('microphone'));
});

test('a delay opens the overlay again with the same choice', () => {
  for (const start of ['any', 'window', 'scrolling', 'recording', 'recordingWindow'] as OverlayStart[]) {
    assert.equal(startFromChoice(choiceFromStart(start)), start);
  }
});

test('video offers no scrolling or all monitors, but the sound switches', () => {
  const shown = visible(withVideo(printScreen, true));
  assert.ok(!shown.includes('scrolling') && !shown.includes('allMonitors'));
  assert.ok(shown.includes('sound') && shown.includes('microphone') && shown.includes('window') && shown.includes('monitor'));
  const items = barItems(withVideo(printScreen, true), { computer: false, microphone: true });
  assert.deepEqual([items.sound.pressed, items.microphone.pressed], [false, true]);
});

test('switching to video and back keeps Window, and leaves scrolling', () => {
  const window = withPick(printScreen, 'window');
  assert.deepEqual(withVideo(withVideo(window, true), false), window);
  assert.equal(withVideo(withPick(window, 'scrolling'), true).pick, 'window');
  assert.equal(withVideo(choiceFromStart('scrolling'), true).pick, 'any');
  assert.equal(withPick(withVideo(printScreen, true), 'scrolling').pick, 'any');
});

test('leaving scrolling goes back to the choice before it', () => {
  const scrolling = withPick(withPick(printScreen, 'window'), 'scrolling');
  assert.equal(withoutScrolling(withPick(scrolling, 'scrolling')).pick, 'window');
  assert.equal(choiceFromStart('scrolling').beforeScrolling, null);
});

test('videos and scrolling captures come from one monitor', () => {
  assert.equal(needsOneMonitor(printScreen), false);
  assert.equal(needsOneMonitor(withPick(printScreen, 'scrolling')), true);
  assert.equal(needsOneMonitor(withVideo(printScreen, true)), true);
});

test('the monitor with most of an area', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1080 };
  const right = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(monitorWithMostOf([left, right], { x: -300, y: 10, width: 400, height: 50 }), left);
  assert.equal(monitorWithMostOf([left, right], { x: -100, y: 10, width: 400, height: 50 }), right);
  assert.equal(monitorWithMostOf([left, right], { x: 0, y: 5000, width: 10, height: 10 }), null);
});
