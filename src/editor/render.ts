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
import {
  LABEL_FONT_WEIGHT,
  STEP_FONT_WEIGHT,
  calloutCornerRadius,
  calloutTail,
  contrastingTextColor,
  labelBox,
  labelFont,
  layoutText,
  stepNumbers,
  stepRadius,
  textOrigin,
} from './labels.ts';
import {
  type Annotation,
  type BoxAnnotation,
  type CalloutAnnotation,
  type LabelAnnotation,
  type Point,
  type StepAnnotation,
  type TextualAnnotation,
  drawingOrder,
  isBoxAnnotation,
  isFilled,
  isLabelAnnotation,
  isRedaction,
} from './model.ts';
import { type PixelRect, blur, coveredPixels, pixelate } from './redact.ts';

/** How strongly a highlight tints what is under it (0 = invisible, 1 = solid). */
export const HIGHLIGHT_OPACITY = 0.5;
/** Shown for blur and pixelate when the original's pixels are not available. */
const PLACEHOLDER_COLOR = '#8a8a8a';

/**
 * Draws one annotation. A step drawn on its own cannot know its number (that depends
 * on the other steps), so it shows 1; use `drawAnnotations` to draw a whole document.
 * `source` is the original image, which blur and pixelate read.
 */
export function drawAnnotation(context: CanvasRenderingContext2D, annotation: Annotation, source?: CanvasImageSource): void {
  if (isLabelAnnotation(annotation)) {
    drawLabel(context, annotation, 1);
    return;
  }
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
      // Rectangle or ellipse: build the outline as a path, fill it if asked, then stroke it
      // so the outline is drawn over the fill (the stroke straddles the path).
      context.beginPath();
      if (annotation.kind === 'ellipse') {
        const { x, y, width, height } = annotation;
        context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      } else {
        context.lineJoin = 'miter';
        context.rect(annotation.x, annotation.y, annotation.width, annotation.height);
      }
      if (isFilled(annotation)) context.fill();
      context.stroke();
    }
  } else if (annotation.kind === 'line') {
    context.beginPath();
    context.moveTo(annotation.start.x, annotation.start.y);
    context.lineTo(annotation.end.x, annotation.end.y);
    context.stroke();
  } else {
    // kind === 'arrow'.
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

/**
 * Draws every annotation, blur and pixelate first (see `drawingOrder`). `source` is the
 * original image; blur and pixelate read its pixels. Export (export.ts) passes it too.
 */
export function drawAnnotations(
  context: CanvasRenderingContext2D,
  annotations: readonly Annotation[],
  source?: CanvasImageSource,
): void {
  // Steps are numbered by their order in the document (see stepNumbers in labels.ts).
  const numbers = stepNumbers(annotations);
  for (const annotation of drawingOrder(annotations)) {
    if (annotation.kind === 'step') drawLabel(context, annotation, numbers.get(annotation.id) ?? 1);
    else drawAnnotation(context, annotation, source);
  }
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

// ---- Labels: text, callouts, and steps (TASK-12) ----

function drawLabel(context: CanvasRenderingContext2D, annotation: LabelAnnotation, stepNumber: number): void {
  context.save();
  if (annotation.kind === 'step') drawStep(context, annotation, stepNumber);
  else if (annotation.kind === 'callout') drawCallout(context, annotation);
  else drawText(context, annotation, annotation.style.color);
  context.restore();
}

/**
 * Draws the lines of a text box or callout. Each line is centred vertically in its line
 * box (`textBaseline = 'middle'`), which is also how the editor's text field lays out
 * lines, so the caret sits on the drawn text while typing.
 */
function drawText(context: CanvasRenderingContext2D, annotation: TextualAnnotation, color: string): void {
  const layout = layoutText(annotation.text, annotation.fontSize);
  const origin = textOrigin(annotation);
  context.font = labelFont(annotation.fontSize, LABEL_FONT_WEIGHT);
  context.fillStyle = color;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  layout.lines.forEach((line, index) => {
    context.fillText(line, origin.x, origin.y + (index + 0.5) * layout.lineHeight);
  });
}

/** A rounded bubble in the annotation's colour with a pointer tail, and the text on it
 * in black or white, whichever reads better. */
function drawCallout(context: CanvasRenderingContext2D, annotation: CalloutAnnotation): void {
  const box = labelBox(annotation);
  const radius = calloutCornerRadius(box, annotation.fontSize);
  const [baseA, tip, baseB] = clockwise(calloutTail(annotation));
  context.fillStyle = annotation.style.color;
  // A soft shadow lifts the bubble off busy screenshots.
  context.shadowColor = 'rgba(0, 0, 0, 0.3)';
  context.shadowBlur = annotation.fontSize * 0.3;
  context.shadowOffsetY = annotation.fontSize * 0.08;
  // Bubble and tail in one path, filled once, so the shadow is not drawn twice where they overlap.
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, radius);
  context.moveTo(baseA.x, baseA.y);
  context.lineTo(tip.x, tip.y);
  context.lineTo(baseB.x, baseB.y);
  context.closePath();
  // With the default 'nonzero' rule, overlapping parts are filled only when both shapes
  // are traced in the same direction; roundRect goes clockwise, and so does the tail.
  context.fill('nonzero');
  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;
  drawText(context, annotation, contrastingTextColor(annotation.style.color));
}

/** The triangle's corners in clockwise order on screen (y pointing down), matching roundRect. */
function clockwise([a, b, c]: [Point, Point, Point]): [Point, Point, Point] {
  // Twice the triangle's signed area (the shoelace formula); positive means clockwise when y points down.
  const signedArea = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  return signedArea >= 0 ? [a, b, c] : [c, b, a];
}

/** A filled circle with a thin white ring and its number in the middle. */
function drawStep(context: CanvasRenderingContext2D, annotation: StepAnnotation, stepNumber: number): void {
  const radius = stepRadius(annotation.fontSize);
  context.beginPath();
  context.arc(annotation.x, annotation.y, radius, 0, Math.PI * 2);
  context.fillStyle = annotation.style.color;
  context.shadowColor = 'rgba(0, 0, 0, 0.3)';
  context.shadowBlur = annotation.fontSize * 0.3;
  context.fill();
  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.lineWidth = Math.max(1, annotation.fontSize * 0.08);
  context.strokeStyle = '#ffffff';
  context.stroke();

  const label = String(stepNumber);
  context.font = labelFont(annotation.fontSize, STEP_FONT_WEIGHT);
  context.fillStyle = contrastingTextColor(annotation.style.color);
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  // Centre the digits' actual ink vertically: digits have no descenders, so 'middle'
  // would sit them slightly high.
  const metrics = context.measureText(label);
  const inkHeight = metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent;
  context.fillText(label, annotation.x, annotation.y + inkHeight / 2);
}
