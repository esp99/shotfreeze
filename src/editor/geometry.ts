// Geometry for annotations: bounds, hit testing, handles, moving, and resizing.
// All coordinates are image pixels (see model.ts). Pure functions, no DOM.

import {
  type Annotation,
  type Box,
  type Point,
  isBoxAnnotation,
  isLabelAnnotation,
  normalizeBox,
} from './model.ts';
import { hitTestLabel, labelBounds, labelHandles, moveLabel, moveTail } from './labels.ts';

/** Handles of a box annotation, named by compass direction, plus the two ends of a segment. */
export type BoxHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type SegmentHandle = 'start' | 'end';
/** The tip of a callout's pointer tail (TASK-12). */
export type LabelHandle = 'tail';
export type Handle = BoxHandle | SegmentHandle | LabelHandle;

const BOX_HANDLES: readonly BoxHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Shortest distance from `point` to the line segment from `a` to `b`. */
export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(point, a);
  // How far along the segment the closest point lies, from 0 (at a) to 1 (at b).
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return distance(point, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Smallest box containing the annotation's geometry (without stroke width). */
export function annotationBounds(annotation: Annotation): Box {
  if (isLabelAnnotation(annotation)) return labelBounds(annotation);
  if (isBoxAnnotation(annotation)) {
    return { x: annotation.x, y: annotation.y, width: annotation.width, height: annotation.height };
  }
  return normalizeBox({
    x: annotation.start.x,
    y: annotation.start.y,
    width: annotation.end.x - annotation.start.x,
    height: annotation.end.y - annotation.start.y,
  });
}

/**
 * Whether a click at `point` hits the annotation. `tolerance` is extra slack in image
 * pixels (the editor passes a few screen pixels converted to image pixels, so thin
 * shapes stay easy to click at any zoom).
 *
 * Rectangles are hit on their outline, not their inside, so a large rectangle does not
 * block clicks on the shapes and image beneath it.
 */
export function hitTest(annotation: Annotation, point: Point, tolerance: number): boolean {
  if (isLabelAnnotation(annotation)) return hitTestLabel(annotation, point, tolerance);
  const reach = annotation.style.strokeWidth / 2 + tolerance;
  if (isBoxAnnotation(annotation)) {
    const { x, y, width, height } = annotation;
    const insideOuter =
      point.x >= x - reach && point.x <= x + width + reach && point.y >= y - reach && point.y <= y + height + reach;
    const insideInner =
      point.x > x + reach && point.x < x + width - reach && point.y > y + reach && point.y < y + height - reach;
    return insideOuter && !insideInner;
  }
  return distanceToSegment(point, annotation.start, annotation.end) <= reach;
}

/** The topmost annotation under `point` (later annotations are drawn on top). */
export function annotationAt(annotations: readonly Annotation[], point: Point, tolerance: number): Annotation | undefined {
  for (let index = annotations.length - 1; index >= 0; index--) {
    if (hitTest(annotations[index], point, tolerance)) return annotations[index];
  }
  return undefined;
}

/** Where each handle of an annotation sits. */
export function handlePositions(annotation: Annotation): { handle: Handle; point: Point }[] {
  if (isLabelAnnotation(annotation)) return labelHandles(annotation);
  if (!isBoxAnnotation(annotation)) {
    return [
      { handle: 'start', point: annotation.start },
      { handle: 'end', point: annotation.end },
    ];
  }
  const { x, y, width, height } = annotation;
  const left = x;
  const centerX = x + width / 2;
  const right = x + width;
  const top = y;
  const centerY = y + height / 2;
  const bottom = y + height;
  const positions: Record<BoxHandle, Point> = {
    nw: { x: left, y: top },
    n: { x: centerX, y: top },
    ne: { x: right, y: top },
    e: { x: right, y: centerY },
    se: { x: right, y: bottom },
    s: { x: centerX, y: bottom },
    sw: { x: left, y: bottom },
    w: { x: left, y: centerY },
  };
  return BOX_HANDLES.map((handle) => ({ handle, point: positions[handle] }));
}

/** The handle under `point`, if any. `radius` is in image pixels. */
export function handleAt(annotation: Annotation, point: Point, radius: number): Handle | undefined {
  // Check the end points / corners before edge midpoints so small shapes stay resizable.
  const candidates = handlePositions(annotation);
  let best: { handle: Handle; distance: number } | undefined;
  for (const { handle, point: position } of candidates) {
    const d = Math.max(Math.abs(position.x - point.x), Math.abs(position.y - point.y));
    if (d <= radius && (!best || d < best.distance)) best = { handle, distance: d };
  }
  return best?.handle;
}

/** The annotation shifted by (dx, dy). */
export function moveAnnotation(annotation: Annotation, dx: number, dy: number): Annotation {
  if (isLabelAnnotation(annotation)) return moveLabel(annotation, dx, dy);
  if (isBoxAnnotation(annotation)) {
    return { ...annotation, x: annotation.x + dx, y: annotation.y + dy };
  }
  return {
    ...annotation,
    start: { x: annotation.start.x + dx, y: annotation.start.y + dy },
    end: { x: annotation.end.x + dx, y: annotation.end.y + dy },
  };
}

/**
 * The annotation with `handle` dragged to `point`. Always start from the annotation as
 * it was when the drag began, not from the previous drag step, so rounding never adds up.
 * Dragging a box handle past the opposite edge flips the box instead of giving it a
 * negative size.
 */
export function resizeAnnotation(annotation: Annotation, handle: Handle, point: Point): Annotation {
  if (isLabelAnnotation(annotation)) return handle === 'tail' ? moveTail(annotation, point) : annotation;
  if (!isBoxAnnotation(annotation)) {
    if (handle === 'start') return { ...annotation, start: { ...point } };
    if (handle === 'end') return { ...annotation, end: { ...point } };
    return annotation;
  }
  if (handle === 'start' || handle === 'end' || handle === 'tail') return annotation;
  let left = annotation.x;
  let top = annotation.y;
  let right = annotation.x + annotation.width;
  let bottom = annotation.y + annotation.height;
  if (handle.includes('w')) left = point.x;
  if (handle.includes('e')) right = point.x;
  if (handle.includes('n')) top = point.y;
  if (handle.includes('s')) bottom = point.y;
  const box = normalizeBox({ x: left, y: top, width: right - left, height: bottom - top });
  return { ...annotation, ...box };
}

/**
 * Builds the annotation being drawn by dragging from `from` to `to`. Box kinds span the
 * two points; segment kinds run from one to the other.
 */
export function annotationFromDrag(template: Annotation, from: Point, to: Point): Annotation {
  // Labels are placed by clicking (see labels.ts), not drawn; dragging just moves them.
  if (isLabelAnnotation(template)) return moveLabel(template, to.x - template.x, to.y - template.y);
  if (isBoxAnnotation(template)) {
    return { ...template, ...normalizeBox({ x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y }) };
  }
  return { ...template, start: { ...from }, end: { ...to } };
}

/** Whether a freshly drawn annotation is too small to be intended (a click, not a drag). */
export function isTooSmall(annotation: Annotation, minimumSize: number): boolean {
  if (isLabelAnnotation(annotation)) return false;
  if (isBoxAnnotation(annotation)) return annotation.width < minimumSize && annotation.height < minimumSize;
  return distance(annotation.start, annotation.end) < minimumSize;
}

/** Arrowhead geometry shared by the editor and, later, export. The head scales with the
 * stroke width; the shaft stops at `shaftEnd` so a thick line never pokes past the tip. */
export function arrowGeometry(start: Point, end: Point, strokeWidth: number) {
  const length = distance(start, end);
  const headLength = Math.min(Math.max(strokeWidth * 3 + 6, 10), Math.max(length, 1));
  const headHalfWidth = headLength * 0.55;
  const ux = length === 0 ? 1 : (end.x - start.x) / length;
  const uy = length === 0 ? 0 : (end.y - start.y) / length;
  const base = { x: end.x - ux * headLength, y: end.y - uy * headLength };
  return {
    shaftEnd: { x: end.x - ux * headLength * 0.8, y: end.y - uy * headLength * 0.8 },
    head: [
      end,
      { x: base.x - uy * headHalfWidth, y: base.y + ux * headHalfWidth },
      { x: base.x + uy * headHalfWidth, y: base.y - ux * headHalfWidth },
    ] as Point[],
  };
}
