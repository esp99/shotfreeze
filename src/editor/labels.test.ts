import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotationAt, annotationBounds, handleAt, hitTest, moveAnnotation, resizeAnnotation } from './geometry.ts';
import {
  applyTextEdit,
  newLabelTemplate,
  placeLabel,
  textEditAt,
  withTextEdit,
} from './label-tools.ts';
import {
  LINE_HEIGHT,
  calloutTail,
  contrastingTextColor,
  hasTextFrame,
  labelBox,
  layoutText,
  newCallout,
  setTextMeasurer,
  stepNumbers,
} from './labels.ts';
import {
  type Annotation,
  type CalloutAnnotation,
  type StepAnnotation,
  type TextAnnotation,
  addAnnotation,
  parseEdits,
  removeAnnotation,
  serializeEdits,
} from './model.ts';
import { undo, commit, createHistory } from './history.ts';

// Every character is 10 image pixels wide, whatever the font, so sizes are predictable.
setTextMeasurer((text) => text.length * 10);

const style = { color: '#ff0000', strokeWidth: 4 };
const text: TextAnnotation = { id: 't', kind: 'text', x: 100, y: 100, text: 'Hello\nWorld!', fontSize: 20, style };
const callout: CalloutAnnotation = {
  id: 'c',
  kind: 'callout',
  x: 200,
  y: 50,
  text: 'Look',
  fontSize: 20,
  tail: { x: 150, y: 300 },
  style,
};
const step = (id: string, x = 0, y = 0): StepAnnotation => ({ id, kind: 'step', x, y, fontSize: 20, style });

test('text is laid out in lines without wrapping', () => {
  const layout = layoutText('Hello\nWorld!', 20);
  assert.deepEqual(layout.lines, ['Hello', 'World!']);
  assert.equal(layout.width, 60);
  assert.equal(layout.lineHeight, 20 * LINE_HEIGHT);
  assert.equal(layout.height, 2 * 20 * LINE_HEIGHT);
});

test('a text box spans its text; a callout bubble adds padding around it', () => {
  assert.deepEqual(labelBox(text), { x: 100, y: 100, width: 60, height: 50 });
  // 'Look' is 40 wide, padding is half the font size on each side.
  assert.deepEqual(labelBox(callout), { x: 200, y: 50, width: 60, height: 45 });
  // The bounds of a callout include its tail.
  assert.deepEqual(annotationBounds(callout), { x: 150, y: 50, width: 110, height: 250 });
});

test('labels are hit anywhere inside, callouts also on their tail', () => {
  assert.ok(hitTest(text, { x: 130, y: 125 }, 2));
  assert.ok(!hitTest(text, { x: 170, y: 125 }, 2));
  assert.ok(hitTest(callout, { x: 230, y: 70 }, 2));
  // Close to the tail's tip, on the line from the bubble's centre.
  assert.ok(hitTest(callout, { x: 152, y: 295 }, 2));
  assert.ok(!hitTest(callout, { x: 300, y: 295 }, 2));
  assert.ok(hitTest(step('s', 50, 50), { x: 60, y: 60 }, 0));
  assert.ok(!hitTest(step('s', 50, 50), { x: 70, y: 70 }, 0));
});

test('the callout tail starts inside the bubble and ends at the tail point', () => {
  const [baseA, tip, baseB] = calloutTail(callout);
  const box = labelBox(callout);
  for (const base of [baseA, baseB]) {
    assert.ok(base.x > box.x && base.x < box.x + box.width && base.y > box.y && base.y < box.y + box.height);
  }
  assert.deepEqual(tip, callout.tail);
});

test('moving a callout moves its tail; dragging the tail handle moves only the tail', () => {
  const moved = moveAnnotation(callout, 10, -5) as CalloutAnnotation;
  assert.deepEqual([moved.x, moved.y, moved.tail], [210, 45, { x: 160, y: 295 }]);
  assert.equal(handleAt(callout, { x: 151, y: 299 }, 4), 'tail');
  const aimed = resizeAnnotation(callout, 'tail', { x: 400, y: 400 }) as CalloutAnnotation;
  assert.deepEqual([aimed.x, aimed.y, aimed.tail], [200, 50, { x: 400, y: 400 }]);
  // Text and steps have no handles and do not resize.
  assert.equal(handleAt(text, { x: 100, y: 100 }, 4), undefined);
  assert.deepEqual(resizeAnnotation(text, 'se', { x: 500, y: 500 }), text);
});

test('moving text and steps shifts their position', () => {
  assert.deepEqual(moveAnnotation(text, 5, 5), { ...text, x: 105, y: 105 });
  assert.deepEqual(moveAnnotation(step('s', 1, 2), 5, 5), step('s', 6, 7));
});

test('steps are numbered in document order and renumber when one is deleted', () => {
  let document = { annotations: [step('a'), text as Annotation, step('b'), step('c')] };
  assert.deepEqual([...stepNumbers(document.annotations)], [['a', 1], ['b', 2], ['c', 3]]);

  let history = createHistory(document);
  history = commit(history, removeAnnotation(document, 'b'));
  assert.deepEqual([...stepNumbers(history.present.annotations)], [['a', 1], ['c', 2]]);
  // Undoing the delete brings the old numbers back.
  history = undo(history);
  assert.deepEqual([...stepNumbers(history.present.annotations)], [['a', 1], ['b', 2], ['c', 3]]);

  // Moving a step keeps its number.
  document = { annotations: history.present.annotations.map((a) => (a.id === 'a' ? moveAnnotation(a, 50, 50) : a)) };
  assert.equal(stepNumbers(document.annotations).get('a'), 1);
});

test('text, callouts, and steps survive edits.json', () => {
  const framed = { color: '#1c2024', strokeWidth: 2, fillColor: '#ffc53d', fillOpacity: 0.5, textColor: '#1c2024' };
  const plain = { color: '#ff0000', strokeWidth: 0, textColor: '#0000ff' };
  const document = {
    annotations: [{ ...text, style: plain }, { ...callout, style: framed }, { ...step('s', 3, 4), style: framed }] as Annotation[],
  };
  const parsed = parseEdits(JSON.parse(JSON.stringify(serializeEdits(document))));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.document, document);
  assert.equal(parsed.skipped, 0);
});

test('labels saved before TASK-32 keep their look', () => {
  // Old labels have only `color` (and an unused width): text was written in it, callouts
  // and steps filled with it and wrote in black or white, steps had a thin white ring.
  const parsed = parseEdits({ version: 1, annotations: [text, callout, step('s', 3, 4)] });
  assert.ok(parsed.ok);
  const [oldText, oldCallout, oldStep] = parsed.document.annotations;
  assert.deepEqual(oldText.style, { color: '#ff0000', strokeWidth: 0, textColor: '#ff0000' });
  assert.deepEqual(oldCallout.style, { color: '#ff0000', strokeWidth: 0, fillColor: '#ff0000', fillOpacity: 1, textColor: '#ffffff' });
  assert.deepEqual(oldStep.style, { color: '#ffffff', strokeWidth: 1.6, fillColor: '#ff0000', fillOpacity: 1, textColor: '#ffffff' });
  // An old text box has no frame, so its bounds are just its text.
  assert.deepEqual(annotationBounds(oldText), labelBox(text));
});

test('a text box with a fill or outline gets a padded frame that is part of it', () => {
  const framed: TextAnnotation = { ...text, style: { color: '#000000', strokeWidth: 2, textColor: '#000000' } };
  assert.ok(hasTextFrame(framed));
  // Padding is 0.3 × font size (6), plus half the outline width.
  assert.deepEqual(annotationBounds(framed), { x: 93, y: 93, width: 74, height: 64 });
  assert.ok(hitTest(framed, { x: 95, y: 95 }, 0));
  assert.ok(!hitTest({ ...framed, style: { ...framed.style, strokeWidth: 0 } }, { x: 95, y: 95 }, 0));
});

test('bad or empty labels are skipped when loading; missing font sizes get the default', () => {
  const parsed = parseEdits({
    version: 1,
    annotations: [
      { id: 'blank', kind: 'text', x: 0, y: 0, text: '   ', fontSize: 20, style },
      { id: 'notext', kind: 'text', x: 0, y: 0, fontSize: 20, style },
      { id: 'notail', kind: 'callout', x: 0, y: 0, text: 'hi', fontSize: 20, style },
      { id: 'nopos', kind: 'step', fontSize: 20, style },
      { id: 'ok', kind: 'text', x: 1, y: 2, text: 'a\r\nb', style },
      { id: 'big', kind: 'step', x: 1, y: 2, fontSize: 1e6, style },
    ],
  });
  assert.ok(parsed.ok);
  assert.equal(parsed.skipped, 4);
  const [ok, big] = parsed.document.annotations as [TextAnnotation, StepAnnotation];
  assert.equal(ok.text, 'a\nb');
  assert.equal(ok.fontSize, 24);
  assert.equal(big.fontSize, 400);
});

test('callout and step numbers read on light and dark colours', () => {
  assert.equal(contrastingTextColor('#ffff00'), '#000000');
  assert.equal(contrastingTextColor('#ffffff'), '#000000');
  assert.equal(contrastingTextColor('#000080'), '#ffffff');
  assert.equal(contrastingTextColor('#e5484d'), '#ffffff');
});

test('a dragged callout points at the start and puts its bubble at the end', () => {
  const template = newLabelTemplate('callout', style, 20) as CalloutAnnotation;
  const right = newCallout(template, { x: 10, y: 10 }, { x: 200, y: 100 });
  assert.deepEqual(right.tail, { x: 10, y: 10 });
  assert.equal(right.x, 200);
  // The first line is centred on the pointer: padding 10 + half a line 12.5.
  assert.equal(right.y, 100 - 22.5);
  // Dragged to the left, the bubble ends at the pointer.
  const left = newCallout(template, { x: 300, y: 10 }, { x: 200, y: 100 });
  assert.equal(left.x + labelBox(left).width, 200);
});

test('clicking with the text tool starts a new text box or edits the one under the pointer', () => {
  const document = { annotations: [text as Annotation] };
  const template = newLabelTemplate('text', style, 20);
  const onEmpty = placeLabel(document, template, { x: 500, y: 500 }, { x: 500, y: 500 }, false, 2);
  assert.equal(onEmpty.kind, 'edit');
  assert.ok(onEmpty.kind === 'edit' && onEmpty.edit.isNew && onEmpty.edit.annotation.kind === 'text');
  const onText = placeLabel(document, template, { x: 110, y: 110 }, { x: 110, y: 110 }, false, 2);
  assert.deepEqual(onText, { kind: 'edit', edit: { annotation: text, isNew: false } });
  const stepAction = placeLabel(document, newLabelTemplate('step', style, 20), { x: 7, y: 8 }, { x: 7, y: 8 }, false, 2);
  assert.ok(stepAction.kind === 'add' && stepAction.annotation.kind === 'step' && stepAction.annotation.x === 7);
});

test('finishing typing adds, updates, or (when empty) removes the label', () => {
  const document = { annotations: [text as Annotation] };
  const fresh: TextAnnotation = { ...text, id: 'n', text: 'New' };
  assert.deepEqual(applyTextEdit(document, { annotation: fresh, isNew: true }), addAnnotation(document, fresh));
  assert.deepEqual(applyTextEdit(document, { annotation: { ...fresh, text: ' \n ' }, isNew: true }), document);
  const changed = { ...text, text: 'Changed' };
  assert.deepEqual(applyTextEdit(document, { annotation: changed, isNew: false }), { annotations: [changed] });
  assert.deepEqual(applyTextEdit(document, { annotation: { ...text, text: '' }, isNew: false }), { annotations: [] });
  // While typing, the document shows the label with its current text.
  assert.deepEqual(withTextEdit(document, { annotation: changed, isNew: false }), { annotations: [changed] });
  assert.equal(withTextEdit(document, null), document);
});

test('double-click editing finds the topmost text box or callout, not other shapes', () => {
  const rectangle: Annotation = { id: 'r', kind: 'rectangle', x: 90, y: 90, width: 100, height: 100, style };
  const document = { annotations: [text as Annotation, rectangle] };
  assert.equal(textEditAt(document, { x: 120, y: 120 }, 2)?.annotation.id, 't');
  assert.equal(textEditAt(document, { x: 400, y: 400 }, 2), null);
  // For selecting, solid labels are found like any other annotation.
  assert.equal(annotationAt([step('s', 0, 0)], { x: 1, y: 1 }, 2)?.id, 's');
});
