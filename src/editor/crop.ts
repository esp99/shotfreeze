// Crop geometry. Pure functions, no DOM.
//
// A crop is a rectangle in the original image's pixels (the same space as annotations).
// It is stored next to the annotations in edits.json (`crop`, absent = no crop) and is
// only applied when showing or exporting the image: original.png and the annotations'
// coordinates are never changed by cropping, so a crop can be adjusted or removed later.
//
// Crops are kept on whole pixels so the exported PNG has whole-pixel edges and the same
// size as the crop shown in the editor.

import type { BoxHandle } from './geometry.ts';
import type { Box, Point } from './model.ts';
import type { Size } from './viewport.ts';

const BOX_HANDLES: readonly BoxHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** The whole image as a box. */
export function fullImageBox(image: Size): Box {
  return { x: 0, y: 0, width: image.width, height: image.height };
}

/**
 * Turns any rectangle (possibly dragged backwards, fractional, or partly outside the
 * image) into a valid crop: whole pixels, inside the image, at least one pixel wide and
 * high. Returns undefined when nothing is left or when it covers the whole image,
 * because a crop of the whole image is the same as no crop.
 */
export function clampCrop(box: Box, image: Size): Box | undefined {
  const left = clamp(Math.round(Math.min(box.x, box.x + box.width)), 0, image.width);
  const right = clamp(Math.round(Math.max(box.x, box.x + box.width)), 0, image.width);
  const top = clamp(Math.round(Math.min(box.y, box.y + box.height)), 0, image.height);
  const bottom = clamp(Math.round(Math.max(box.y, box.y + box.height)), 0, image.height);
  if (right - left < 1 || bottom - top < 1) return undefined;
  if (left === 0 && top === 0 && right === image.width && bottom === image.height) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The part of the image that is shown and exported: the crop if there is a valid one,
 * otherwise the whole image. Export (TASK-14) renders exactly this rectangle, so the
 * output size is `width` x `height` image pixels.
 */
export function effectiveCrop(image: Size, crop: Box | undefined): Box {
  return (crop && clampCrop(crop, image)) ?? fullImageBox(image);
}

/** Whether `point` lies inside `box` (edges included). */
export function containsPoint(box: Box, point: Point): boolean {
  return point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
}

/** Where the eight handles of a crop rectangle sit. */
export function cropHandlePositions(box: Box): { handle: BoxHandle; point: Point }[] {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const positions: Record<BoxHandle, Point> = {
    nw: { x: box.x, y: box.y },
    n: { x: centerX, y: box.y },
    ne: { x: right, y: box.y },
    e: { x: right, y: centerY },
    se: { x: right, y: bottom },
    s: { x: centerX, y: bottom },
    sw: { x: box.x, y: bottom },
    w: { x: box.x, y: centerY },
  };
  return BOX_HANDLES.map((handle) => ({ handle, point: positions[handle] }));
}

/** The crop handle under `point`, if any. `radius` is in image pixels. */
export function cropHandleAt(box: Box, point: Point, radius: number): BoxHandle | undefined {
  let best: { handle: BoxHandle; distance: number } | undefined;
  for (const { handle, point: position } of cropHandlePositions(box)) {
    const d = Math.max(Math.abs(position.x - point.x), Math.abs(position.y - point.y));
    if (d <= radius && (!best || d < best.distance)) best = { handle, distance: d };
  }
  return best?.handle;
}

/**
 * The crop rectangle with `handle` dragged to `point`, kept inside the image and on whole
 * pixels. Like annotation resizing, it always starts from the rectangle as it was when
 * the drag began; dragging past the opposite edge flips it. Never smaller than 1 x 1.
 */
export function resizeCrop(original: Box, handle: BoxHandle, point: Point, image: Size): Box {
  const x = clamp(Math.round(point.x), 0, image.width);
  const y = clamp(Math.round(point.y), 0, image.height);
  let left = original.x;
  let top = original.y;
  let right = original.x + original.width;
  let bottom = original.y + original.height;
  if (handle.includes('w')) left = x;
  if (handle.includes('e')) right = x;
  if (handle.includes('n')) top = y;
  if (handle.includes('s')) bottom = y;
  return atLeastOnePixel({ left, top, right, bottom }, image);
}

/** The crop rectangle dragged by (dx, dy), stopping at the image's edges. */
export function moveCrop(original: Box, dx: number, dy: number, image: Size): Box {
  const width = Math.min(original.width, image.width);
  const height = Math.min(original.height, image.height);
  return {
    x: clamp(Math.round(original.x + dx), 0, image.width - width),
    y: clamp(Math.round(original.y + dy), 0, image.height - height),
    width,
    height,
  };
}

/** A new crop rectangle drawn by dragging from `from` to `to`, inside the image. */
export function cropFromDrag(from: Point, to: Point, image: Size): Box {
  const x1 = clamp(Math.round(from.x), 0, image.width);
  const y1 = clamp(Math.round(from.y), 0, image.height);
  const x2 = clamp(Math.round(to.x), 0, image.width);
  const y2 = clamp(Math.round(to.y), 0, image.height);
  return atLeastOnePixel(
    { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) },
    image,
  );
}

export function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Orders the edges and widens a collapsed rectangle to one pixel, staying inside the image. */
function atLeastOnePixel(edges: { left: number; top: number; right: number; bottom: number }, image: Size): Box {
  let left = Math.min(edges.left, edges.right);
  let right = Math.max(edges.left, edges.right);
  let top = Math.min(edges.top, edges.bottom);
  let bottom = Math.max(edges.top, edges.bottom);
  if (right - left < 1) {
    if (right < image.width) right = left + 1;
    else left = right - 1;
  }
  if (bottom - top < 1) {
    if (bottom < image.height) bottom = top + 1;
    else top = bottom - 1;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
