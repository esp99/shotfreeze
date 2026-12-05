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
  isBoxKind,
  restyleAnnotation,
  sameStyle,
  sanitizeStyle,
  serializeEdits,
  supportsFill,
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

test('lines, ellipses, and fill survive a save and reload', () => {
  const ellipse: Annotation = {
    id: 'e1',
    kind: 'ellipse',
    x: 5,
    y: 6,
    width: 70,
    height: 30,
    style: { color: '#0000ff', strokeWidth: 2, fill: true },
  };
  const line: Annotation = {
    id: 'l1',
    kind: 'line',
    start: { x: 0, y: 0 },
    end: { x: 9, y: 9 },
    style: { color: '#123456', strokeWidth: 5 },
  };
  const text = JSON.stringify(serializeEdits({ annotations: [ellipse, line, rectangle] }));
  const parsed = parseEdits(JSON.parse(text));
  assert.deepEqual(parsed, { ok: true, document: { annotations: [ellipse, line, rectangle] }, skipped: 0 });
  // Unfilled shapes do not gain a `fill` field, so their JSON is the same as before fill existed.
  assert.ok(!text.includes('"fill":false'));
  assert.equal(EDITS_VERSION, 1);
});

test('fill is optional, boolean, and only kept when on', () => {
  const plain = { color: '#000000', strokeWidth: 2 };
  assert.deepEqual(sanitizeStyle({ ...plain, fill: false }), plain);
  assert.deepEqual(sanitizeStyle({ ...plain, fill: 'yes' }), plain);
  assert.deepEqual(sanitizeStyle({ ...plain, fill: true }), { ...plain, fill: true });
  // The settings file always has `fill`; false must read as "no fill" even over a filled fallback.
  assert.deepEqual(sanitizeStyle({ ...plain, fill: false }, { ...DEFAULT_STYLE, fill: true }), plain);
  const filled = restyleAnnotation(rectangle, { fill: true });
  assert.equal(filled.style.fill, true);
  assert.equal(restyleAnnotation(filled, { color: '#00ff00' }).style.fill, true);
  assert.equal(restyleAnnotation(filled, { fill: false }).style.fill, undefined);
  assert.ok(!sameStyle(filled.style, rectangle.style));
  assert.ok(supportsFill('rectangle') && supportsFill('ellipse'));
  assert.ok(!supportsFill('arrow') && !supportsFill('line'));
  assert.ok(isBoxKind('ellipse') && !isBoxKind('line'));
});
