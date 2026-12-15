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
  hasTextFrame,
  labelBounds,
  labelBox,
  labelFont,
  layoutText,
  stepNumbers,
  stepRadius,
  textFrame,
  textOrigin,
} from './labels.ts';
import {
  type Annotation,
  type Box,
  type BoxAnnotation,
  type CalloutAnnotation,
  type LabelAnnotation,
  type Point,
  type StepAnnotation,
  type TextAnnotation,
  type TextualAnnotation,
  drawingOrder,
  isBoxAnnotation,
  isLabelAnnotation,
  isRedaction,
  styleOf,
} from './model.ts';
import { type Paint, paintOf } from './paint.ts';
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
  const paint = paintOf(annotation);
  const { color, strokeWidth } = styleOf(annotation);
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
      fillAndStroke(context, paint);
    }
  } else if (annotation.kind === 'line') {
    context.beginPath();
    context.moveTo(annotation.start.x, annotation.start.y);
    context.lineTo(annotation.end.x, annotation.end.y);
    context.stroke();
  } else {
    // kind === 'arrow': the shaft stops a little inside each head so its round cap does
    // not poke out of the head's tip.
    const atEnd = arrowGeometry(annotation.start, annotation.end, strokeWidth);
    const atStart = arrowGeometry(annotation.end, annotation.start, strokeWidth);
    const shaftStart = paint.heads.start ? atStart.shaftEnd : annotation.start;
    const shaftEnd = paint.heads.end ? atEnd.shaftEnd : annotation.end;
    context.beginPath();
    context.moveTo(shaftStart.x, shaftStart.y);
    context.lineTo(shaftEnd.x, shaftEnd.y);
    context.stroke();
    if (paint.heads.end) drawArrowHead(context, atEnd.head);
    if (paint.heads.start) drawArrowHead(context, atStart.head);
  }
  context.restore();
}

function drawArrowHead(context: CanvasRenderingContext2D, head: Point[]): void {
  context.beginPath();
  context.moveTo(head[0].x, head[0].y);
  context.lineTo(head[1].x, head[1].y);
  context.lineTo(head[2].x, head[2].y);
  context.closePath();
  context.fill();
}

/**
 * Fills the current path (at the fill's opacity) and then strokes it, so the outline sits
 * over the fill. Either can be missing.
 */
function fillAndStroke(context: CanvasRenderingContext2D, paint: Paint): void {
  if (paint.fill) {
    context.save();
    context.fillStyle = paint.fill.color;
    context.globalAlpha = paint.fill.opacity;
    // With the default 'nonzero' rule, overlapping parts of one path (a callout's bubble
    // and tail) are filled once when both are traced in the same direction.
    context.fill('nonzero');
    context.restore();
  }
  if (paint.outline) {
    context.strokeStyle = paint.outline.color;
    context.lineWidth = paint.outline.width;
    context.stroke();
  }
}

/** A soft drop shadow, in image pixels, that lifts bubbles and steps off busy screenshots. */
interface Shadow {
  blur: number;
  offsetY: number;
}

/**
 * Draws the drop shadow of a shape (callouts and steps) under where its fill will go.
 * Only an opaque fill gets one; through a see-through fill the shadow would show.
 *
 * The canvas's own `shadowBlur` is not used on the target directly (TASK-35): the browser
 * blurs differently on the GPU-backed editor canvas than on the export canvas, and even
 * at different positions on the same canvas, so Copy and Export did not match the
 * editor. It also ignores the zoom. Instead the shadow is drawn once, in image pixels,
 * on a small CPU-backed canvas aligned to whole image pixels, and that patch is drawn
 * onto the target like an image: the same pixels in the editor and in the export, scaled
 * with the zoom like everything else.
 *
 * `area` is the shape's extent in image pixels; `trace` adds the shape to a path.
 */
function drawShadow(
  context: CanvasRenderingContext2D,
  paint: Paint,
  shadow: Shadow,
  area: Box,
  trace: (path: CanvasPath) => void,
): void {
  if (!paint.fill || paint.fill.opacity !== 1 || typeof OffscreenCanvas !== 'function') return;
  // The blur fades out within about 1.5 × shadowBlur (three standard deviations).
  const margin = Math.ceil(shadow.blur * 1.5 + Math.abs(shadow.offsetY)) + 1;
  const left = Math.floor(area.x) - margin;
  const top = Math.floor(area.y) - margin;
  const width = Math.ceil(area.x + area.width) + margin - left;
  const height = Math.ceil(area.y + area.height) + margin - top;
  const patch = new OffscreenCanvas(width, height);
  // `willReadFrequently` keeps this canvas on the CPU, whose blur gives the same result
  // wherever and whenever it runs.
  const patchContext = patch.getContext('2d', { willReadFrequently: true });
  if (!patchContext) return;
  // Trace the shape one patch width to the left, outside the patch, and shift only its
  // shadow back in: the patch then holds the shadow alone, without the shape.
  patchContext.translate(-left - width, -top);
  patchContext.shadowColor = 'rgba(0, 0, 0, 0.3)';
  patchContext.shadowBlur = shadow.blur;
  patchContext.shadowOffsetX = width;
  patchContext.shadowOffsetY = shadow.offsetY;
  patchContext.fillStyle = '#000';
  patchContext.beginPath();
  trace(patchContext);
  patchContext.fill('nonzero');
  context.drawImage(patch, left, top);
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
  // Web workers (the library's thumbnail worker) have no HTML elements at all.
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight };
  if (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame) {
    return { width: source.displayWidth, height: source.displayHeight };
  }
  // Canvases, OffscreenCanvas, and ImageBitmap have plain numeric sizes.
  if ('width' in source && typeof source.width === 'number' && typeof source.height === 'number') {
    return { width: source.width, height: source.height };
  }
  return null;
}

// ---- Labels: text, callouts, and steps (TASK-12, styles TASK-32) ----

function drawLabel(context: CanvasRenderingContext2D, annotation: LabelAnnotation, stepNumber: number): void {
  const paint = paintOf(annotation);
  context.save();
  if (annotation.kind === 'step') drawStep(context, annotation, paint, stepNumber);
  else if (annotation.kind === 'callout') drawCallout(context, annotation, paint);
  else {
    if (hasTextFrame(annotation)) drawTextFrame(context, annotation, paint);
    drawText(context, annotation, paint.textColor);
  }
  context.restore();
}

/** The rounded box behind a text box that has a fill or an outline. */
function drawTextFrame(context: CanvasRenderingContext2D, annotation: TextAnnotation, paint: Paint): void {
  const frame = textFrame(annotation);
  context.beginPath();
  context.roundRect(frame.x, frame.y, frame.width, frame.height, annotation.fontSize * 0.2);
  context.lineJoin = 'round';
  fillAndStroke(context, paint);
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

/** A rounded bubble with a pointer tail, with its fill and outline, and the text on it. */
function drawCallout(context: CanvasRenderingContext2D, annotation: CalloutAnnotation, paint: Paint): void {
  const box = labelBox(annotation);
  const radius = calloutCornerRadius(box, annotation.fontSize);
  const tail = clockwise(calloutTail(annotation));
  // Bubble and tail in one path, filled once, so the shadow is not drawn twice where they
  // overlap (roundRect goes clockwise, and so does the tail; see `fillAndStroke`).
  const shadow = { blur: annotation.fontSize * 0.3, offsetY: annotation.fontSize * 0.08 };
  drawShadow(context, paint, shadow, labelBounds(annotation), (target) => traceBubble(target, box, radius, tail));
  context.beginPath();
  traceBubble(context, box, radius, tail);
  fillAndStroke(context, { ...paint, outline: null });
  if (paint.outline) strokeCalloutOutline(context, annotation, box, radius, tail, paint.outline);
  drawText(context, annotation, paint.textColor);
}

function traceBubble(context: CanvasPath, box: Box, radius: number, tail: [Point, Point, Point]): void {
  context.roundRect(box.x, box.y, box.width, box.height, radius);
  traceTriangle(context, tail);
}

function traceTriangle(context: CanvasPath, [a, b, c]: [Point, Point, Point]): void {
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.lineTo(c.x, c.y);
  context.closePath();
}

/**
 * Outlines a callout's bubble and tail as one shape. Stroking the path directly would
 * also draw the tail's edges inside the bubble, so the stroke is clipped to what lies
 * outside both the bubble and the tail and drawn twice as wide: what remains is an
 * outline of the full width just outside the shape, with no seam where the tail joins.
 */
function strokeCalloutOutline(
  context: CanvasRenderingContext2D,
  annotation: CalloutAnnotation,
  box: Box,
  radius: number,
  tail: [Point, Point, Point],
  outline: { color: string; width: number },
): void {
  const bounds = labelBounds(annotation);
  const margin = outline.width * 2 + 2;
  const around = () =>
    context.rect(bounds.x - margin, bounds.y - margin, bounds.width + margin * 2, bounds.height + margin * 2);
  context.save();
  // Outside the bubble: the area around it with the bubble cut out ('evenodd')...
  context.beginPath();
  around();
  context.roundRect(box.x, box.y, box.width, box.height, radius);
  context.clip('evenodd');
  // ...and outside the tail. A second clip intersects with the first.
  context.beginPath();
  around();
  traceTriangle(context, tail);
  context.clip('evenodd');
  context.beginPath();
  traceBubble(context, box, radius, tail);
  context.strokeStyle = outline.color;
  context.lineWidth = outline.width * 2;
  context.lineJoin = 'round';
  context.stroke();
  context.restore();
}

/** The triangle's corners in clockwise order on screen (y pointing down), matching roundRect. */
function clockwise([a, b, c]: [Point, Point, Point]): [Point, Point, Point] {
  // Twice the triangle's signed area (the shoelace formula); positive means clockwise when y points down.
  const signedArea = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  return signedArea >= 0 ? [a, b, c] : [c, b, a];
}

/** A circle with its fill and outline (before TASK-32 always a thin white ring), and its number. */
function drawStep(context: CanvasRenderingContext2D, annotation: StepAnnotation, paint: Paint, stepNumber: number): void {
  const radius = stepRadius(annotation.fontSize);
  const traceCircle = (path: CanvasPath) => path.arc(annotation.x, annotation.y, radius, 0, Math.PI * 2);
  const area = { x: annotation.x - radius, y: annotation.y - radius, width: radius * 2, height: radius * 2 };
  drawShadow(context, paint, { blur: annotation.fontSize * 0.3, offsetY: 0 }, area, traceCircle);
  context.beginPath();
  traceCircle(context);
  fillAndStroke(context, paint);

  const label = String(stepNumber);
  context.font = labelFont(annotation.fontSize, STEP_FONT_WEIGHT);
  context.fillStyle = paint.textColor;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  // Centre the digits' actual ink vertically: digits have no descenders, so 'middle'
  // would sit them slightly high.
  const metrics = context.measureText(label);
  const inkHeight = metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent;
  context.fillText(label, annotation.x, annotation.y + inkHeight / 2);
}
