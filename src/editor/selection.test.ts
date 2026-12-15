import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amend, commit, createHistory, undo } from './history.ts';
import { estimateTextWidth, setTextMeasurer } from './labels.ts';
import type { Annotation, Box, BoxAnnotation, CalloutAnnotation, EditsDocument, SegmentAnnotation, Style } from './model.ts';
import { commonValue, idsTouching, moveAnnotations, removeAnnotations, restyleInGroup, toggleId, touchesBox, unionIds } from './selection.ts';

setTextMeasurer(estimateTextWidth);

const style: Style = { color: '#ff0000', strokeWidth: 4 };
const filled: Style = { ...style, fillColor: '#00ff00', fillOpacity: 1 };
const labelStyle: Style = { color: '#000000', strokeWidth: 0, fillColor: '#ffffff', fillOpacity: 1, textColor: '#000000' };
const rectangle: BoxAnnotation = { id: 'r', kind: 'rectangle', x: 100, y: 100, width: 200, height: 100, style };
const ellipse: BoxAnnotation = { ...rectangle, id: 'e', kind: 'ellipse' };
const blur: BoxAnnotation = { ...rectangle, id: 'b', kind: 'blur' };
const highlight: BoxAnnotation = { ...rectangle, id: 'h', kind: 'highlight' };
const arrow: SegmentAnnotation = { id: 'a', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 100, y: 100 }, style };
const callout: CalloutAnnotation = {
  id: 'c',
  kind: 'callout',
  x: 400,
  y: 100,
  text: 'Hi',
  fontSize: 20,
  tail: { x: 300, y: 300 },
  style: labelStyle,
};
const step: Annotation = { id: 's', kind: 'step', x: 50, y: 200, fontSize: 20, style: labelStyle };
const at = (x: number, y: number, width = 10, height = 10): Box => ({ x, y, width, height });

test('Shift+click adds and removes ids; a marquee adds without repeating', () => {
  assert.deepEqual(toggleId(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleId(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(unionIds(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
});

test('a marquee touches an unfilled rectangle on its outline, not in its empty middle', () => {
  assert.ok(touchesBox(rectangle, at(95, 140)));
  assert.ok(touchesBox(rectangle, at(0, 0, 500, 500)));
  assert.ok(touchesBox(rectangle, at(150, 150, 300, 10)));
  assert.ok(!touchesBox(rectangle, at(150, 140)));
  assert.ok(!touchesBox(rectangle, at(310, 140)));
  assert.ok(touchesBox({ ...rectangle, style: filled }, at(150, 140)));
  assert.ok(touchesBox(blur, at(150, 140)));
});

test('a marquee touches the ellipse itself, not the corners of its box', () => {
  assert.ok(!touchesBox(ellipse, at(100, 100)));
  assert.ok(touchesBox(ellipse, at(100, 145)));
  assert.ok(!touchesBox(ellipse, at(195, 145)));
  assert.ok(touchesBox(ellipse, at(0, 0, 500, 500)));
  assert.ok(touchesBox({ ...ellipse, style: filled }, at(195, 145)));
});

test('a marquee touches lines along their length and arrows at their head', () => {
  assert.ok(touchesBox(arrow, at(45, 45)));
  assert.ok(!touchesBox(arrow, at(60, 20))); // inside the bounding box, away from the line
  assert.ok(touchesBox(arrow, at(40, 50, 20, 0))); // a marquee without height
  const thick: SegmentAnnotation = { ...arrow, end: { x: 100, y: 0 }, style: { ...style, strokeWidth: 10 } };
  assert.ok(touchesBox(thick, at(70, 12, 2, 2))); // only the head reaches this far
  assert.ok(!touchesBox({ ...thick, style: { ...thick.style, arrowHeads: 'none' } }, at(70, 12, 2, 2)));
  assert.ok(!touchesBox(thick, at(20, 12, 2, 2)));
});

test('a marquee touches a callout at its tail and a step at its circle', () => {
  assert.ok(touchesBox(callout, at(410, 110)));
  assert.ok(touchesBox(callout, at(298, 290)));
  assert.ok(!touchesBox(callout, at(300, 110)));
  assert.ok(touchesBox(step, at(50, 200)));
  assert.ok(!touchesBox(step, at(33, 183, 2, 2))); // the corner outside the circle
});

test('annotations hidden by the crop are not selected', () => {
  const all = [rectangle, arrow, callout];
  const everything = at(-50, -50, 1000, 1000);
  assert.deepEqual(idsTouching(all, everything, at(0, 0, 800, 600)), ['r', 'a', 'c']);
  assert.deepEqual(idsTouching(all, everything, at(0, 0, 60, 60)), ['a']);
  assert.deepEqual(idsTouching(all, at(500, 500), at(0, 0, 60, 60)), []);
});

const edits: EditsDocument = { annotations: [rectangle, arrow, callout, blur], crop: at(0, 0, 600, 400) };

test('a group move shifts every part of the selected annotations and nothing else', () => {
  const moved = moveAnnotations(edits, ['a', 'c'], 3, -2);
  assert.deepEqual(moved.annotations, [
    rectangle,
    { ...arrow, start: { x: 3, y: -2 }, end: { x: 103, y: 98 } },
    { ...callout, x: 403, y: 98, tail: { x: 303, y: 298 } },
    blur,
  ]);
  assert.deepEqual(moved.crop, edits.crop);
});

test('deleting a group keeps the rest and the crop', () => {
  const left = removeAnnotations(edits, ['r', 'c']);
  assert.deepEqual(left, { annotations: [arrow, blur], crop: edits.crop });
});

test('a group restyle changes only what each kind has', () => {
  const change = { color: '#0000ff', strokeWidth: 0, fillColor: '#00ff00', fillOpacity: 0.5 };
  assert.deepEqual(restyleInGroup(rectangle, change).style, change);
  assert.deepEqual(restyleInGroup(arrow, change).style, { color: '#0000ff', strokeWidth: 4, arrowHeads: 'end' });
  assert.equal(restyleInGroup(blur, change), blur);
  assert.deepEqual(restyleInGroup(highlight, change).style, { color: '#0000ff', strokeWidth: 4 });
  assert.equal(restyleInGroup(highlight, { strokeWidth: 9 }), highlight);
});

test('a restyle can depend on each annotation', () => {
  const widen = (_kind: string, current: Style) => ({ strokeWidth: current.strokeWidth * 2 });
  assert.equal(restyleInGroup(rectangle, widen).style.strokeWidth, 8);
  assert.equal(restyleInGroup({ ...rectangle, style: { ...style, strokeWidth: 1 } }, widen).style.strokeWidth, 2);
});

test('the panel shows a value only when the whole group shares it', () => {
  assert.equal(commonValue([4, 4]), 4);
  assert.equal(commonValue([4, 5]), undefined);
  assert.equal(commonValue([]), undefined);
});

test('holding an arrow key stays one undo step', () => {
  let history = commit(createHistory(edits), moveAnnotations(edits, ['r'], 1, 0));
  for (let repeat = 0; repeat < 3; repeat++) history = amend(history, moveAnnotations(history.present, ['r'], 1, 0));
  assert.deepEqual(history.present.annotations[0], { ...rectangle, x: 104 });
  assert.equal(undo(history).present, edits);
});
