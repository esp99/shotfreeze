// Selecting and changing several annotations at once (TASK-25). Pure functions, no DOM.
//
// The selection is a list of annotation ids, in the order they were selected. Each
// document operation below returns one new document for the whole group, so committing it
// makes one undo step however many annotations it touched.

import { arrowGeometry, moveAnnotation } from './geometry.ts';
import { calloutTail, labelBounds, labelBox } from './labels.ts';
import {
  type Annotation,
  type Box,
  type EditsDocument,
  type Point,
  type SegmentAnnotation,
  type Style,
  findAnnotation,
  isBoxAnnotation,
  isFilled,
  isFilledBox,
  isLabelAnnotation,
  isRedaction,
  restyleAnnotation,
  styleOf,
} from './model.ts';

// ---- The list of selected ids ----

/** Adds `id` to the selection, or removes it when it is already selected (Shift+click). */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}

/** `ids` with those of `added` that are not in it yet at the end. */
export function unionIds(ids: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...ids, ...added])];
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** The annotations with these ids, in the same order. Ids that no longer exist are left out. */
export function annotationsWithIds(document: EditsDocument, ids: readonly string[]): Annotation[] {
  return ids.flatMap((id) => findAnnotation(document, id) ?? []);
}

// ---- Marquee ----

const insideBox = (point: Point, box: Box) =>
  point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;

const grow = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + by * 2,
  height: box.height + by * 2,
});

const corners = ({ x, y, width, height }: Box): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

/** The part two boxes have in common, or null when they do not touch. Boxes that only
 * share an edge touch, so a marquee dragged in a straight line (no height) still works. */
export function intersectBoxes(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width >= 0 && height >= 0 ? { x, y, width, height } : null;
}

/**
 * Whether the line segment from `a` to `b` touches the box. Walks along the segment as
 * t = 0 (at a) to 1 (at b) and keeps the stretch that lies between the box's left and
 * right edges and between its top and bottom edges; something must remain.
 */
function segmentTouchesBox(a: Point, b: Point, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [start, delta, low, high] of [
    [a.x, b.x - a.x, box.x, box.x + box.width],
    [a.y, b.y - a.y, box.y, box.y + box.height],
  ]) {
    if (delta === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const t1 = (low - start) / delta;
    const t2 = (high - start) / delta;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from <= to;
}

function triangleTouchesBox([a, b, c]: Point[], box: Box): boolean {
  if (segmentTouchesBox(a, b, box) || segmentTouchesBox(b, c, box) || segmentTouchesBox(c, a, box)) return true;
  // No edge touches the box, so it lies completely inside or completely outside the
  // triangle: inside when one of its points is on the same side of all three edges.
  const point = { x: box.x, y: box.y };
  const side = (p: Point, q: Point) => Math.sign((q.x - p.x) * (point.y - p.y) - (q.y - p.y) * (point.x - p.x));
  return side(a, b) !== 0 && side(a, b) === side(b, c) && side(b, c) === side(c, a);
}

/** Whether the box touches the ellipse filling `bounds`, or with `outlineOnly` the band
 * of `reach` on both sides of its outline. */
function ellipseTouchesBox(bounds: Box, reach: number, outlineOnly: boolean, box: Box): boolean {
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  /** Whether `point` is inside the ellipse grown by `by`: (dx / rx)^2 + (dy / ry)^2 <= 1. */
  const inside = (point: Point, by: number) => {
    const radiusX = bounds.width / 2 + by;
    const radiusY = bounds.height / 2 + by;
    if (radiusX <= 0 || radiusY <= 0) return false;
    return ((point.x - center.x) / radiusX) ** 2 + ((point.y - center.y) / radiusY) ** 2 <= 1;
  };
  const closest = {
    x: Math.max(box.x, Math.min(box.x + box.width, center.x)),
    y: Math.max(box.y, Math.min(box.y + box.height, center.y)),
  };
  if (!inside(closest, reach)) return false;
  // A box whose corners are all in the empty middle does not reach the outline.
  return !outlineOnly || !corners(box).every((corner) => inside(corner, -reach));
}

function segmentAnnotationTouchesBox(annotation: SegmentAnnotation, box: Box): boolean {
  const { start, end } = annotation;
  const { strokeWidth, arrowHeads } = styleOf(annotation);
  if (segmentTouchesBox(start, end, grow(box, strokeWidth / 2))) return true;
  if (annotation.kind !== 'arrow' || arrowHeads === 'none') return false;
  // Arrow heads are wider than the line.
  return (
    triangleTouchesBox(arrowGeometry(start, end, strokeWidth).head, box) ||
    (arrowHeads === 'both' && triangleTouchesBox(arrowGeometry(end, start, strokeWidth).head, box))
  );
}

/**
 * Whether the marquee `box` touches what the annotation draws. It follows the same idea
 * as clicking (`hitTest` in geometry.ts): an unfilled rectangle or ellipse counts by its
 * outline, so a marquee drawn completely inside a large frame selects what is in the
 * frame and not the frame itself.
 */
export function touchesBox(annotation: Annotation, box: Box): boolean {
  if (isLabelAnnotation(annotation)) {
    if (annotation.kind === 'text') return intersectBoxes(labelBounds(annotation), box) !== null;
    const main = labelBox(annotation);
    if (annotation.kind === 'step') return ellipseTouchesBox(main, 0, false, box);
    return intersectBoxes(main, box) !== null || triangleTouchesBox(calloutTail(annotation), box);
  }
  if (!isBoxAnnotation(annotation)) return segmentAnnotationTouchesBox(annotation, box);
  if (isFilledBox(annotation)) return intersectBoxes(annotation, box) !== null;
  const reach = annotation.style.strokeWidth / 2;
  const outlineOnly = !isFilled(annotation);
  if (annotation.kind === 'ellipse') return ellipseTouchesBox(annotation, reach, outlineOnly, box);
  if (!intersectBoxes(grow(annotation, reach), box)) return false;
  const middle = grow(annotation, -reach);
  const hasMiddle = middle.width > 0 && middle.height > 0;
  return !(outlineOnly && hasMiddle && corners(box).every((corner) => insideBox(corner, middle)));
}

/**
 * The ids of the annotations a marquee selects, in document order. `visible` is the part
 * of the image that is shown: what the crop hides cannot be selected, like when clicking.
 */
export function idsTouching(annotations: readonly Annotation[], marquee: Box, visible: Box): string[] {
  const box = intersectBoxes(marquee, visible);
  return box ? annotations.filter((annotation) => touchesBox(annotation, box)).map((annotation) => annotation.id) : [];
}

// ---- Changing the group ----

/** The document with `change` applied to each annotation in `ids`. Their places in the
 * list (and so the step numbers and what covers what) stay the same. */
export function changeAnnotations(
  document: EditsDocument,
  ids: readonly string[],
  change: (annotation: Annotation) => Annotation,
): EditsDocument {
  return {
    ...document,
    annotations: document.annotations.map((annotation) => (ids.includes(annotation.id) ? change(annotation) : annotation)),
  };
}

export function moveAnnotations(document: EditsDocument, ids: readonly string[], dx: number, dy: number): EditsDocument {
  return changeAnnotations(document, ids, (annotation) => moveAnnotation(annotation, dx, dy));
}

export function removeAnnotations(document: EditsDocument, ids: readonly string[]): EditsDocument {
  return { ...document, annotations: document.annotations.filter((annotation) => !ids.includes(annotation.id)) };
}

/** A style change: fixed fields, or worked out from each annotation's kind and current style. */
export type StyleChange = Partial<Style> | ((kind: string, style: Style) => Partial<Style>);

export const resolveStyleChange = (change: StyleChange, kind: string, style: Style): Partial<Style> =>
  typeof change === 'function' ? change(kind, style) : change;

/**
 * The annotation with the parts of a style change that mean something for its kind. In a
 * mixed group, blur and pixelate have no look to change, a highlight only has a colour,
 * and a line or arrow cannot do without its line, so "no outline" skips it. Fields such
 * as the fill are dropped for kinds without one by `restyleAnnotation`. An annotation the
 * change does not apply to is returned as it is (the same object).
 */
export function restyleInGroup(annotation: Annotation, change: StyleChange): Annotation {
  if (isRedaction(annotation)) return annotation;
  const fields = { ...resolveStyleChange(change, annotation.kind, styleOf(annotation)) };
  const isLine = annotation.kind === 'arrow' || annotation.kind === 'line';
  if (annotation.kind === 'highlight' || (isLine && fields.strokeWidth === 0)) delete fields.strokeWidth;
  return Object.keys(fields).length === 0 ? annotation : restyleAnnotation(annotation, fields);
}

/** The value all items share, or undefined when there are none or they differ. */
export function commonValue<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}
