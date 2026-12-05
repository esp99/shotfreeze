import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Annotation,
  DEFAULT_STYLE,
  type EditsDocument,
  EDITS_VERSION,
  addAnnotation,
  emptyDocument,
  parseEdits,
  removeAnnotation,
  replaceAnnotation,
  restyleAnnotation,
  sanitizeStyle,
  serializeEdits,
  setCrop,
} from './model.ts';

const rectangle: Annotation = {
  id: 'r1',
  kind: 'rectangle',
  x: 10,
  y: 20,
  width: 30,
  height: 40,
  style: { color: '#ff0000', strokeWidth: 3 },
};
const arrow: Annotation = {
  id: 'a1',
  kind: 'arrow',
  start: { x: 1, y: 2 },
  end: { x: 100.5, y: 50.25 },
  style: { color: '#00ff00', strokeWidth: 6 },
};

test('a capture without edits opens as an empty document', () => {
  assert.deepEqual(parseEdits(null), { ok: true, document: emptyDocument(), skipped: 0 });
});

test('edits survive a save and reload as the same editable objects', () => {
  const document = { annotations: [rectangle, arrow] };
  // Round-trip through JSON text, exactly as edits.json is written and read.
  const reloaded = parseEdits(JSON.parse(JSON.stringify(serializeEdits(document))));
  assert.deepEqual(reloaded, { ok: true, document, skipped: 0 });
});

test('edits.json carries a version and image-pixel coordinates', () => {
  const file = serializeEdits({ annotations: [rectangle] });
  assert.equal(file.version, EDITS_VERSION);
  assert.deepEqual(file.annotations[0], rectangle);
});

test('files from before versioning are read as version 1', () => {
  const result = parseEdits({ annotations: [rectangle] });
  assert.deepEqual(result, { ok: true, document: { annotations: [rectangle] }, skipped: 0 });
});

test('files from a newer app version are refused so they are not overwritten', () => {
  const result = parseEdits({ version: EDITS_VERSION + 1, annotations: [] });
  assert.equal(result.ok, false);
});

test('unusable annotations are skipped and invalid styles repaired', () => {
  const result = parseEdits({
    version: 1,
    annotations: [
      { kind: 'mystery', x: 0 },
      { kind: 'rectangle', x: 'a', y: 0, width: 1, height: 1 },
      { kind: 'arrow', start: { x: 0, y: 0 } },
      { id: 'ok', kind: 'rectangle', x: 5, y: 5, width: -4, height: 2, style: { color: 'red', strokeWidth: 500 } },
    ],
  });
  assert.ok(result.ok);
  assert.equal(result.skipped, 3);
  assert.deepEqual(result.document.annotations, [
    { id: 'ok', kind: 'rectangle', x: 1, y: 5, width: 4, height: 2, style: { color: DEFAULT_STYLE.color, strokeWidth: 64 } },
  ]);
});

test('duplicate and missing ids are replaced with unique ones', () => {
  const { id: _, ...withoutId } = arrow;
  const result = parseEdits({ version: 1, annotations: [rectangle, rectangle, withoutId] });
  assert.ok(result.ok);
  const ids = result.document.annotations.map((annotation) => annotation.id);
  assert.equal(ids[0], 'r1');
  assert.equal(new Set(ids).size, 3);
});

test('document operations never change the previous document', () => {
  const empty = emptyDocument();
  const one = addAnnotation(empty, rectangle);
  const two = addAnnotation(one, arrow);
  const moved = replaceAnnotation(two, { ...rectangle, x: 99 });
  const removed = removeAnnotation(moved, 'a1');
  assert.deepEqual(empty.annotations, []);
  assert.deepEqual(two.annotations, [rectangle, arrow]);
  assert.equal((moved.annotations[0] as typeof rectangle & { x: number }).x, 99);
  assert.equal(rectangle.kind === 'rectangle' && rectangle.x, 10);
  assert.deepEqual(removed.annotations.map((a) => a.id), ['r1']);
});

test('restyling validates the new values', () => {
  const restyled = restyleAnnotation(rectangle, { color: '#ABCDEF', strokeWidth: 0 });
  assert.deepEqual(restyled.style, { color: '#abcdef', strokeWidth: 1 });
  assert.deepEqual(restyleAnnotation(rectangle, { color: 'nope' }).style, rectangle.style);
  assert.deepEqual(sanitizeStyle(undefined), DEFAULT_STYLE);
});

// ---- Crop (TASK-10) ----

test('a crop survives a save and reload', () => {
  const document = { annotations: [rectangle], crop: { x: 5, y: 6, width: 70, height: 80 } };
  const reloaded = parseEdits(JSON.parse(JSON.stringify(serializeEdits(document))));
  assert.deepEqual(reloaded, { ok: true, document, skipped: 0 });
  assert.equal(serializeEdits(document).version, EDITS_VERSION);
});

test('files without a crop load as uncropped and are saved without one', () => {
  const parsed = parseEdits({ version: 1, annotations: [rectangle] });
  assert.ok(parsed.ok);
  assert.equal(parsed.document.crop, undefined);
  assert.ok(!('crop' in serializeEdits(parsed.document)));
});

test('an unusable saved crop is ignored, a backwards one normalized', () => {
  for (const crop of [null, 'x', { x: 1, y: 2, width: 'a', height: 3 }, { x: 1, y: 2, width: 0, height: 3 }]) {
    const parsed = parseEdits({ version: 1, annotations: [], crop });
    assert.ok(parsed.ok);
    assert.equal(parsed.document.crop, undefined);
  }
  const parsed = parseEdits({ version: 1, annotations: [], crop: { x: 50, y: 50, width: -20, height: -10 } });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.document.crop, { x: 30, y: 40, width: 20, height: 10 });
});

test('setting and clearing the crop never touches the annotations', () => {
  const start: EditsDocument = { annotations: [rectangle, arrow] };
  const cropped = setCrop(start, { x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual(cropped.crop, { x: 1, y: 2, width: 3, height: 4 });
  assert.equal(cropped.annotations, start.annotations);
  assert.equal(start.crop, undefined, 'the input document is unchanged');
  const cleared = setCrop(cropped, undefined);
  assert.ok(!('crop' in cleared));
  assert.deepEqual(cleared, start);
});

test('annotation edits keep the crop', () => {
  const crop = { x: 1, y: 2, width: 3, height: 4 };
  let document = setCrop(emptyDocument(), crop);
  document = addAnnotation(document, rectangle);
  document = replaceAnnotation(document, restyleAnnotation(rectangle, { color: '#123456' }));
  document = removeAnnotation(document, 'nothing');
  assert.deepEqual(document.crop, crop);
  document = removeAnnotation(document, rectangle.id);
  assert.deepEqual(document, { annotations: [], crop });
});
