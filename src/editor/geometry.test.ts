import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  annotationAt,
  annotationFromDrag,
  arrowGeometry,
  handleAt,
  hitTest,
  isTooSmall,
  moveAnnotation,
  resizeAnnotation,
} from './geometry.ts';
import type { Annotation, BoxAnnotation, SegmentAnnotation } from './model.ts';

const style = { color: '#ff0000', strokeWidth: 4 };
const box: BoxAnnotation = { id: 'b', kind: 'rectangle', x: 100, y: 100, width: 200, height: 100, style };
const arrow: SegmentAnnotation = { id: 'a', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, style };

test('rectangles are hit on their outline, not inside', () => {
  assert.ok(hitTest(box, { x: 100, y: 150 }, 3));
  assert.ok(hitTest(box, { x: 104, y: 150 }, 3)); // within half the stroke plus tolerance
  assert.ok(!hitTest(box, { x: 200, y: 150 }, 3));
  assert.ok(!hitTest(box, { x: 50, y: 150 }, 3));
});

test('arrows are hit near their shaft', () => {
  assert.ok(hitTest(arrow, { x: 50, y: 4 }, 3));
  assert.ok(!hitTest(arrow, { x: 50, y: 10 }, 3));
  assert.ok(!hitTest(arrow, { x: 110, y: 0 }, 3));
});

test('the topmost annotation wins', () => {
  const crossing: SegmentAnnotation = { ...arrow, id: 'top', start: { x: 90, y: 150 }, end: { x: 120, y: 150 } };
  assert.equal(annotationAt([box, crossing], { x: 100, y: 150 }, 2)?.id, 'top');
  assert.equal(annotationAt([crossing, box], { x: 100, y: 150 }, 2)?.id, 'b');
  assert.equal(annotationAt([box], { x: 0, y: 0 }, 2), undefined);
});

test('handles are found at corners, edges, and segment ends', () => {
  assert.equal(handleAt(box, { x: 301, y: 199 }, 5), 'se');
  assert.equal(handleAt(box, { x: 200, y: 100 }, 5), 'n');
  assert.equal(handleAt(box, { x: 200, y: 150 }, 5), undefined);
  assert.equal(handleAt(arrow, { x: 98, y: 2 }, 5), 'end');
});

test('moving shifts every point', () => {
  assert.deepEqual(moveAnnotation(box, 5, -10), { ...box, x: 105, y: 90 });
  assert.deepEqual(moveAnnotation(arrow, 1, 2), { ...arrow, start: { x: 1, y: 2 }, end: { x: 101, y: 2 } });
});

test('resizing moves only the dragged edges', () => {
  assert.deepEqual(resizeAnnotation(box, 'se', { x: 400, y: 300 }), { ...box, width: 300, height: 200 });
  assert.deepEqual(resizeAnnotation(box, 'w', { x: 50, y: 999 }), { ...box, x: 50, width: 250 });
  assert.deepEqual(resizeAnnotation(box, 'n', { x: 0, y: 150 }), { ...box, y: 150, height: 50 });
});

test('dragging a handle past the opposite edge flips the box', () => {
  const flipped = resizeAnnotation(box, 'e', { x: 50, y: 0 });
  assert.deepEqual(flipped, { ...box, x: 50, width: 50 });
});

test('resizing an arrow moves one end', () => {
  assert.deepEqual(resizeAnnotation(arrow, 'start', { x: -5, y: 7 }), { ...arrow, start: { x: -5, y: 7 } });
});

test('drawing builds shapes from the drag', () => {
  const drawn = annotationFromDrag(box, { x: 50, y: 60 }, { x: 10, y: 20 });
  assert.deepEqual(drawn, { ...box, x: 10, y: 20, width: 40, height: 40 });
  const drawnArrow = annotationFromDrag(arrow, { x: 5, y: 5 }, { x: 6, y: 6 });
  assert.ok(isTooSmall(drawnArrow, 3));
  assert.ok(!isTooSmall(drawn as Annotation, 3));
});

test('arrowheads end at the tip and the shaft stops inside the head', () => {
  const { shaftEnd, head } = arrowGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, 4);
  assert.deepEqual(head[0], { x: 100, y: 0 });
  assert.ok(shaftEnd.x < 100 && shaftEnd.x > head[1].x);
  assert.ok(Math.abs(head[1].y + head[2].y) < 1e-9); // symmetric around the shaft
});

test('blur, pixelate, and highlight are hit anywhere inside their box', () => {
  for (const kind of ['blur', 'pixelate', 'highlight'] as const) {
    const filled: BoxAnnotation = { ...box, id: kind, kind };
    assert.ok(hitTest(filled, { x: 200, y: 150 }, 3), kind);
    assert.ok(hitTest(filled, { x: 98, y: 150 }, 3), kind);
    assert.ok(!hitTest(filled, { x: 50, y: 150 }, 3), kind);
  }
});

test('blur and pixelate sit below other annotations for hit testing too', () => {
  const blurBox: BoxAnnotation = { ...box, id: 'blur', kind: 'blur' };
  const crossing: SegmentAnnotation = { ...arrow, id: 'arrow', start: { x: 150, y: 150 }, end: { x: 250, y: 150 } };
  // The blur was added last, but the arrow is drawn on top of it, so the arrow wins.
  assert.equal(annotationAt([crossing, blurBox], { x: 200, y: 150 }, 2)?.id, 'arrow');
  assert.equal(annotationAt([crossing, blurBox], { x: 200, y: 180 }, 2)?.id, 'blur');
});
