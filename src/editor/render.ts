// Draws annotations onto a 2D canvas context whose transform maps image pixels to the
// canvas. Kept separate from the editor page so export (TASK-14) can draw the same
// shapes onto a full-resolution canvas and get exactly what the editor shows.
//
// `source` is the original image (original.png, in image-pixel space). Blur and
// pixelate need it: they are computed from the ORIGINAL's pixels under their box, never
// from annotations already drawn there. They are drawn first, directly over the image,
// and every other annotation goes on top (see `drawingOrder` in model.ts). Without a
// source, or if its pixels cannot be read, they draw a solid grey placeholder, so the
// area stays hidden either way.

import { arrowGeometry } from './geometry.ts';
import { type Annotation, type BoxAnnotation, drawingOrder, isBoxAnnotation, isRedaction } from './model.ts';
import { type PixelRect, blur, coveredPixels, pixelate } from './redact.ts';

/** How strongly a highlight tints what is under it (0 = invisible, 1 = solid). */
export const HIGHLIGHT_OPACITY = 0.5;
/** Shown for blur and pixelate when the original's pixels are not available. */
const PLACEHOLDER_COLOR = '#8a8a8a';

export function drawAnnotation(context: CanvasRenderingContext2D, annotation: Annotation, source?: CanvasImageSource): void {
  const { color, strokeWidth } = annotation.style;
  context.save();
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = strokeWidth;
  context.lineJoin = 'round';
  context.lineCap = 'round';

  if (isBoxAnnotation(annotation)) {
    if (isRedaction(annotation)) {
      drawRedaction(context, annotation, source);
    } else if (annotation.kind === 'highlight') {
      // Multiply darkens like a highlighter pen: white paper takes the colour, dark text
      // stays dark and readable. The partial opacity keeps strong colours from drowning it.
      context.globalCompositeOperation = 'multiply';
      context.globalAlpha = HIGHLIGHT_OPACITY;
      context.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
    } else {
      // kind === 'rectangle'
      context.lineJoin = 'miter';
      context.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
    }
  } else {
    // kind === 'arrow' (the only segment kind so far).
    const { shaftEnd, head } = arrowGeometry(annotation.start, annotation.end, strokeWidth);
    context.beginPath();
    context.moveTo(annotation.start.x, annotation.start.y);
    context.lineTo(shaftEnd.x, shaftEnd.y);
    context.stroke();
    context.beginPath();
    context.moveTo(head[0].x, head[0].y);
    context.lineTo(head[1].x, head[1].y);
    context.lineTo(head[2].x, head[2].y);
    context.closePath();
    context.fill();
  }
  context.restore();
}

export function drawAnnotations(
  context: CanvasRenderingContext2D,
  annotations: readonly Annotation[],
  source?: CanvasImageSource,
): void {
  for (const annotation of drawingOrder(annotations)) drawAnnotation(context, annotation, source);
  if (source) forgetRemovedPatches(source, annotations);
}

// ---- Blur and pixelate ----

/** A processed patch, remembered with the geometry and settings it was made for. */
interface CachedPatch {
  key: string;
  patch: OffscreenCanvas;
}

// The editor redraws every frame, and processing pixels is too slow to repeat each
// time. Patches are kept per source image and per annotation id: one entry per
// annotation, replaced whenever its key (kind, covered pixels) changes, e.g. on every
// step of a drag. A WeakMap lets the cache disappear together with its source image.
const patchCache = new WeakMap<object, Map<string, CachedPatch>>();

function drawRedaction(context: CanvasRenderingContext2D, annotation: BoxAnnotation, source?: CanvasImageSource): void {
  const size = source ? sourceSize(source) : null;
  if (!source || !size || size.width === 0 || size.height === 0) {
    drawPlaceholder(context, annotation);
    return;
  }
  const area = coveredPixels(annotation, size.width, size.height);
  // Entirely outside the image: there is nothing to hide.
  if (area.width === 0 || area.height === 0) return;

  let patches = patchCache.get(source);
  if (!patches) {
    patches = new Map();
    patchCache.set(source, patches);
  }
  const key = `${annotation.kind}:${area.left},${area.top},${area.width},${area.height}`;
  let cached = patches.get(annotation.id);
  if (!cached || cached.key !== key) {
    const patch = makePatch(source, annotation.kind, area);
    if (!patch) {
      drawPlaceholder(context, annotation);
      return;
    }
    cached = { key, patch };
    patches.set(annotation.id, cached);
  }
  // Drawn at whole image pixels, covering the box's fractional edges completely.
  context.drawImage(cached.patch, area.left, area.top);
}

/** Reads the original's pixels under `area` and blurs or pixelates them. Returns null
 * if the pixels cannot be read (for example a canvas "tainted" by another origin). */
function makePatch(source: CanvasImageSource, kind: string, area: PixelRect): OffscreenCanvas | null {
  try {
    const scratch = new OffscreenCanvas(area.width, area.height);
    const scratchContext = scratch.getContext('2d', { willReadFrequently: true });
    if (!scratchContext) return null;
    // Copy exactly the covered pixels, one to one, without smoothing.
    scratchContext.imageSmoothingEnabled = false;
    scratchContext.drawImage(source, area.left, area.top, area.width, area.height, 0, 0, area.width, area.height);
    const original = scratchContext.getImageData(0, 0, area.width, area.height);
    const processed = kind === 'blur' ? blur(original) : pixelate(original);
    const patch = new OffscreenCanvas(area.width, area.height);
    const patchContext = patch.getContext('2d');
    if (!patchContext) return null;
    patchContext.putImageData(new ImageData(processed.data, processed.width, processed.height), 0, 0);
    return patch;
  } catch (error) {
    console.warn('Could not read the image to blur or pixelate it', error);
    return null;
  }
}

function drawPlaceholder(context: CanvasRenderingContext2D, annotation: BoxAnnotation): void {
  context.fillStyle = PLACEHOLDER_COLOR;
  context.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
}

/** Drops cached patches of annotations that no longer exist (deleted, or a finished draft). */
function forgetRemovedPatches(source: CanvasImageSource, annotations: readonly Annotation[]): void {
  const patches = patchCache.get(source);
  if (!patches || patches.size === 0) return;
  const ids = new Set(annotations.map((annotation) => annotation.id));
  for (const id of patches.keys()) if (!ids.has(id)) patches.delete(id);
}

/** Pixel size of any image the canvas can draw, or null if it cannot be told. */
function sourceSize(source: CanvasImageSource): { width: number; height: number } | null {
  if (source instanceof HTMLImageElement) return { width: source.naturalWidth, height: source.naturalHeight };
  if (source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight };
  if (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame) {
    return { width: source.displayWidth, height: source.displayHeight };
  }
  // Canvases, OffscreenCanvas, and ImageBitmap have plain numeric sizes.
  if ('width' in source && typeof source.width === 'number' && typeof source.height === 'number') {
    return { width: source.width, height: source.height };
  }
  return null;
}
