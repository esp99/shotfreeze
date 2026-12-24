import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Annotation,
  DEFAULT_STYLE,
  type EditsDocument,
  EDITS_VERSION,
  addAnnotation,
  drawingOrder,
  emptyDocument,
  isRedaction,
  parseEdits,
  removeAnnotation,
  replaceAnnotation,
  isBoxKind,
  restyleAnnotation,
  sameDocument,
  sameStyle,
  sanitizeStyle,
  serializeEdits,
  supportsFill,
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
  style: { color: '#00ff00', strokeWidth: 6, arrowHeads: 'end' },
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

test('a document is the same after a change is taken back, and not after a move or a crop', () => {
  const document = { annotations: [rectangle, arrow] };
  assert.ok(sameDocument(document, { annotations: [{ ...rectangle }, { ...arrow }] }));
  assert.ok(!sameDocument(document, { annotations: [{ ...rectangle, x: 11 }, arrow] }));
  assert.ok(!sameDocument(document, { annotations: [arrow, rectangle] }));
  assert.ok(!sameDocument(document, setCrop(document, { x: 0, y: 0, width: 5, height: 5 })));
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
  const restyled = restyleAnnotation(rectangle, { color: '#ABCDEF', strokeWidth: -3 });
  // Closed shapes may have no outline (0); lines and arrows stay at least 1 pixel wide.
  assert.deepEqual(restyled.style, { color: '#abcdef', strokeWidth: 0 });
  assert.equal(restyleAnnotation(arrow, { strokeWidth: 0 }).style.strokeWidth, 1);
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
    style: { color: '#0000ff', strokeWidth: 2, fillColor: '#ffd400', fillOpacity: 0.25 },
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
  // Unfilled shapes gain no fill fields, so their JSON is the same as before fill existed.
  assert.ok(!text.includes('"fill":false'));
  assert.ok(!text.includes('"fill":'));
  assert.equal(EDITS_VERSION, 1);
});

test('old filled shapes (fill: true) read as a solid fill in the outline colour', () => {
  const old = { id: 'e', kind: 'ellipse', x: 0, y: 0, width: 10, height: 10, style: { color: '#0000ff', strokeWidth: 2, fill: true } };
  const parsed = parseEdits({ version: 1, annotations: [old, { ...old, id: 'r', kind: 'rectangle', style: { color: '#00ff00', strokeWidth: 3 } }] });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.document.annotations[0].style, { color: '#0000ff', strokeWidth: 2, fillColor: '#0000ff', fillOpacity: 1 });
  assert.deepEqual(parsed.document.annotations[1].style, { color: '#00ff00', strokeWidth: 3 });
});

test('fill is optional: no fill colour means no fill, and opacity is kept between 0 and 1', () => {
  const plain = { color: '#000000', strokeWidth: 2 };
  assert.deepEqual(sanitizeStyle({ ...plain, fill: false }), plain);
  assert.deepEqual(sanitizeStyle({ ...plain, fillColor: 'yellow' }), plain);
  assert.deepEqual(sanitizeStyle({ ...plain, fillColor: '#FFD400', fillOpacity: 7 }), { ...plain, fillColor: '#ffd400', fillOpacity: 1 });
  assert.deepEqual(sanitizeStyle({ ...plain, fillColor: '#ffd400' }), { ...plain, fillColor: '#ffd400', fillOpacity: 1 });
  const filled = restyleAnnotation(rectangle, { fillColor: '#ffd400', fillOpacity: 0.3 });
  assert.equal(filled.style.fillColor, '#ffd400');
  assert.equal(restyleAnnotation(filled, { color: '#00ff00' }).style.fillOpacity, 0.3);
  assert.deepEqual(restyleAnnotation(filled, { fillColor: undefined }).style, rectangle.style);
  assert.ok(!sameStyle(filled.style, rectangle.style));
  // Arrows and lines cannot be filled; a fill colour given to them is dropped.
  assert.equal(restyleAnnotation(arrow, { fillColor: '#ffffff' }).style.fillColor, undefined);
  assert.ok(supportsFill('rectangle') && supportsFill('ellipse') && supportsFill('callout'));
  assert.ok(!supportsFill('arrow') && !supportsFill('line') && !supportsFill('blur'));
  assert.ok(isBoxKind('ellipse') && !isBoxKind('line'));
});

test('arrow heads: absent means at the end; invalid values are ignored', () => {
  const old = { id: 'a', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 5, y: 5 }, style: { color: '#ff0000', strokeWidth: 4 } };
  const parsed = parseEdits({ annotations: [old, { ...old, id: 'b', style: { ...old.style, arrowHeads: 'both' } }, { ...old, id: 'c', style: { ...old.style, arrowHeads: 'sideways' } }] });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.document.annotations.map((a) => a.style.arrowHeads), ['end', 'both', 'end']);
  assert.equal(restyleAnnotation(arrow, { arrowHeads: 'none' }).style.arrowHeads, 'none');
});

test('blur, pixelate, and highlight round-trip through edits.json version 1', () => {
  const style = { color: '#ffd400', strokeWidth: 4 };
  const annotations: Annotation[] = [
    { id: 'b', kind: 'blur', x: 1, y: 2, width: 30, height: 40, style },
    { id: 'p', kind: 'pixelate', x: 5, y: 6, width: 70, height: 80, style },
    { id: 'h', kind: 'highlight', x: 9, y: 10, width: 11, height: 12, style },
  ];
  const file = serializeEdits({ annotations });
  assert.equal(file.version, 1);
  const parsed = parseEdits(JSON.parse(JSON.stringify(file)));
  assert.ok(parsed.ok);
  assert.equal(parsed.skipped, 0);
  assert.deepEqual(parsed.document.annotations, annotations);
});

test('drawing order puts blur and pixelate first and keeps the rest in order', () => {
  const style = { color: '#ff0000', strokeWidth: 4 };
  const plain: Annotation = { id: 'r', kind: 'rectangle', x: 0, y: 0, width: 5, height: 5, style };
  const blurred: Annotation = { id: 'b', kind: 'blur', x: 0, y: 0, width: 5, height: 5, style };
  const highlight: Annotation = { id: 'h', kind: 'highlight', x: 0, y: 0, width: 5, height: 5, style };
  const pixelated: Annotation = { id: 'p', kind: 'pixelate', x: 0, y: 0, width: 5, height: 5, style };
  assert.deepEqual(
    drawingOrder([plain, blurred, highlight, pixelated]).map((annotation) => annotation.id),
    ['b', 'p', 'r', 'h'],
  );
  assert.ok(isRedaction(blurred) && isRedaction(pixelated) && !isRedaction(highlight));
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
