import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Annotation,
  DEFAULT_STYLE,
  EDITS_VERSION,
  addAnnotation,
  emptyDocument,
  parseEdits,
  removeAnnotation,
  replaceAnnotation,
  restyleAnnotation,
  sanitizeStyle,
  serializeEdits,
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
