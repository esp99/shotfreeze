// Geometry for annotations: bounds, hit testing, handles, moving, and resizing.
// All coordinates are image pixels (see model.ts). Pure functions, no DOM.

import {
  type Annotation,
  type Box,
  type Point,
  drawingOrder,
  isBoxAnnotation,
  isFilled,
  isFilledBox,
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
 * Whether `point` lies inside the ellipse that fills `box`, grown (or, with a negative
 * `grow`, shrunk) by `grow` on every side. An ellipse with no width or height left
 * contains nothing.
 */
function insideEllipse(box: Box, point: Point, grow: number): boolean {
  const radiusX = box.width / 2 + grow;
  const radiusY = box.height / 2 + grow;
  if (radiusX <= 0 || radiusY <= 0) return false;
  // The ellipse equation: (dx / rx)^2 + (dy / ry)^2 <= 1 for points inside.
  const dx = (point.x - (box.x + box.width / 2)) / radiusX;
  const dy = (point.y - (box.y + box.height / 2)) / radiusY;
  return dx * dx + dy * dy <= 1;
}

/**
 * Whether a click at `point` hits the annotation. `tolerance` is extra slack in image
 * pixels (the editor passes a few screen pixels converted to image pixels, so thin
 * shapes stay easy to click at any zoom).
 *
 * Unfilled rectangles and ellipses are hit on their outline, not their inside, so a large
 * shape does not block clicks on the shapes and image beneath it. Filled ones, and the
 * kinds that always cover their area (blur, pixelate, highlight), are hit anywhere on them.
 */
export function hitTest(annotation: Annotation, point: Point, tolerance: number): boolean {
  if (isLabelAnnotation(annotation)) return hitTestLabel(annotation, point, tolerance);
  const reach = annotation.style.strokeWidth / 2 + tolerance;
  if (isBoxAnnotation(annotation)) {
    const filled = isFilled(annotation);
    if (annotation.kind === 'ellipse') {
      // Growing and shrinking the radii by `reach` gives a band around the outline. That
      // is not exactly a constant distance on very flat ellipses, but close enough to click.
      return insideEllipse(annotation, point, reach) && (filled || !insideEllipse(annotation, point, -reach));
    }
    const { x, y, width, height } = annotation;
    const insideOuter =
      point.x >= x - reach && point.x <= x + width + reach && point.y >= y - reach && point.y <= y + height + reach;
    if (isFilledBox(annotation)) return insideOuter;
    const insideInner =
      point.x > x + reach && point.x < x + width - reach && point.y > y + reach && point.y < y + height - reach;
    return insideOuter && (filled || !insideInner);
  }
  return distanceToSegment(point, annotation.start, annotation.end) <= reach;
}

/** The topmost annotation under `point`, in the order they are drawn (see `drawingOrder`). */
export function annotationAt(annotations: readonly Annotation[], point: Point, tolerance: number): Annotation | undefined {
  const ordered = drawingOrder(annotations);
  for (let index = ordered.length - 1; index >= 0; index--) {
    if (hitTest(ordered[index], point, tolerance)) return ordered[index];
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

// ---- Shift constraints ----

/** The eight directions a constrained segment may point in, 45 degrees apart, starting
 * at "right" and turning clockwise (image y grows downwards). Exact values, so a
 * horizontal line stays exactly horizontal instead of being off by rounding. */
const DIRECTIONS_45: readonly Point[] = [
  { x: 1, y: 0 },
  { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  { x: 0, y: 1 },
  { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  { x: -1, y: 0 },
  { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  { x: 0, y: -1 },
  { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
];

/**
 * Where a segment's free end goes when Shift is held: the closest point to `point` on the
 * nearest multiple of 45 degrees through `anchor` (the fixed end). Projecting, instead of
 * keeping the pointer's distance, means a nearly horizontal drag ends right below or
 * above the pointer.
 */
export function constrainSegmentEnd(anchor: Point, point: Point): Point {
  const dx = point.x - anchor.x;
  const dy = point.y - anchor.y;
  if (dx === 0 && dy === 0) return { ...anchor };
  // atan2 gives the angle in radians; dividing by a quarter of pi counts 45-degree steps.
  const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const direction = DIRECTIONS_45[((step % 8) + 8) % 8];
  const along = dx * direction.x + dy * direction.y;
  return { x: anchor.x + direction.x * along, y: anchor.y + direction.y * along };
}

/**
 * Where a box's free corner goes when Shift is held: the box from `anchor` (the fixed
 * corner) becomes a square, as large as the bigger of the two drag distances, on the side
 * of the anchor the pointer is on.
 */
export function constrainBoxCorner(anchor: Point, point: Point): Point {
  const dx = point.x - anchor.x;
  const dy = point.y - anchor.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: anchor.x + (dx < 0 ? -side : side), y: anchor.y + (dy < 0 ? -side : side) };
}

const boxBetween = (a: Point, b: Point): Box => normalizeBox({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y });

/**
 * The annotation with `handle` dragged to `point`. Always start from the annotation as
 * it was when the drag began, not from the previous drag step, so rounding never adds up.
 * Dragging a box handle past the opposite edge flips the box instead of giving it a
 * negative size.
 *
 * With `constrain` (Shift held), a segment end snaps to 45 degrees around the other end,
 * a box corner makes a square with the opposite corner, and a box edge makes a square
 * whose other side is centred where the box was.
 */
export function resizeAnnotation(annotation: Annotation, handle: Handle, point: Point, constrain = false): Annotation {
  if (isLabelAnnotation(annotation)) return handle === 'tail' ? moveTail(annotation, point) : annotation;
  if (!isBoxAnnotation(annotation)) {
    if (handle === 'start') {
      return { ...annotation, start: constrain ? constrainSegmentEnd(annotation.end, point) : { ...point } };
    }
    if (handle === 'end') {
      return { ...annotation, end: constrain ? constrainSegmentEnd(annotation.start, point) : { ...point } };
    }
    return annotation;
  }
  if (handle === 'start' || handle === 'end' || handle === 'tail') return annotation;
  if (constrain) return { ...annotation, ...constrainedBoxResize(annotation, handle, point) };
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

/** Square resize of a box by one of its handles (see `resizeAnnotation`). */
function constrainedBoxResize(box: Box, handle: BoxHandle, point: Point): Box {
  const left = box.x;
  const top = box.y;
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  if (handle.length === 2) {
    // A corner: the opposite corner stays put.
    const anchor = { x: handle.includes('w') ? right : left, y: handle.includes('n') ? bottom : top };
    return boxBetween(anchor, constrainBoxCorner(anchor, point));
  }
  if (handle === 'e' || handle === 'w') {
    // The opposite edge stays put; the height follows the new width, around the old middle.
    const fixedX = handle === 'e' ? left : right;
    const side = Math.abs(point.x - fixedX);
    const centerY = top + box.height / 2;
    return boxBetween({ x: fixedX, y: centerY - side / 2 }, { x: point.x, y: centerY + side / 2 });
  }
  const fixedY = handle === 's' ? top : bottom;
  const side = Math.abs(point.y - fixedY);
  const centerX = left + box.width / 2;
  return boxBetween({ x: centerX - side / 2, y: fixedY }, { x: centerX + side / 2, y: point.y });
}

/**
 * Builds the annotation being drawn by dragging from `from` to `to`. Box kinds span the
 * two points; segment kinds run from one to the other. With `constrain` (Shift held),
 * boxes become squares (so ellipses become circles) and segments snap to 45 degrees.
 */
export function annotationFromDrag(template: Annotation, from: Point, to: Point, constrain = false): Annotation {
  // Labels are placed by clicking (see labels.ts), not drawn; dragging just moves them.
  if (isLabelAnnotation(template)) return moveLabel(template, to.x - template.x, to.y - template.y);
  if (isBoxAnnotation(template)) {
    return { ...template, ...boxBetween(from, constrain ? constrainBoxCorner(from, to) : to) };
  }
  return { ...template, start: { ...from }, end: constrain ? constrainSegmentEnd(from, to) : { ...to } };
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
