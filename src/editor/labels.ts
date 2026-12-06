// Geometry for label annotations (TASK-12): text, speech-bubble callouts, and numbered
// steps. Like geometry.ts this is pure logic in image pixels; render.ts draws the result
// and the editor uses it for hit testing, handles, and placing the text field.
//
// A label's size comes from its text and font size, so measuring text is the one thing
// here that needs a browser. In the editor (and export) the text is measured with a
// canvas, exactly as it is drawn. Under Node, in `npm test`, there is no canvas, and an
// estimate based on the number of characters is used instead.

import { distanceToSegment } from './geometry.ts';
import {
  type Annotation,
  type Box,
  type CalloutAnnotation,
  type LabelAnnotation,
  type Point,
  type StepAnnotation,
  type TextAnnotation,
  type TextualAnnotation,
  styleOf,
} from './model.ts';

/** Font for text and callouts, as a CSS font family list. */
export const LABEL_FONT_FAMILY = '"Segoe UI", system-ui, sans-serif';
/** Distance between the baselines of two lines, as a multiple of the font size. */
export const LINE_HEIGHT = 1.25;
/** Weight of the text in text boxes and callouts. Steps use bold numbers. */
export const LABEL_FONT_WEIGHT = 600;
export const STEP_FONT_WEIGHT = 700;

/** The CSS `font` value for a label, e.g. `600 24px "Segoe UI", ...`. */
export function labelFont(fontSize: number, weight: number = LABEL_FONT_WEIGHT): string {
  return `${weight} ${fontSize}px ${LABEL_FONT_FAMILY}`;
}

// ---- Measuring text ----

/** Measures the width of one line of text in a given CSS font. */
export type TextMeasurer = (text: string, font: string, fontSize: number) => number;

/** Rough width when no canvas is available: an average character is about 0.55 em. */
export const estimateTextWidth: TextMeasurer = (text, _font, fontSize) => text.length * fontSize * 0.55;

let measuringContext: OffscreenCanvasRenderingContext2D | null | undefined;

/**
 * Measures with an off-screen canvas when the page has one (the editor's WebView), so
 * the boxes fit the drawn text exactly. `OffscreenCanvas` is a canvas that is never
 * shown; one shared instance is created on first use.
 */
const canvasTextWidth: TextMeasurer = (text, font, fontSize) => {
  if (measuringContext === undefined) {
    measuringContext = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1).getContext('2d') : null;
  }
  if (!measuringContext) return estimateTextWidth(text, font, fontSize);
  measuringContext.font = font;
  return measuringContext.measureText(text).width;
};

let measureTextWidth: TextMeasurer = canvasTextWidth;

/** Replaces the text measurer (used by tests to get predictable sizes). Returns the old one. */
export function setTextMeasurer(measurer: TextMeasurer): TextMeasurer {
  const previous = measureTextWidth;
  measureTextWidth = measurer;
  return previous;
}

export interface TextLayout {
  lines: string[];
  /** Width of the longest line. */
  width: number;
  /** Number of lines times the line height. */
  height: number;
  lineHeight: number;
}

/** Splits text into lines and measures it. Text is never wrapped: only `\n` breaks lines. */
export function layoutText(text: string, fontSize: number): TextLayout {
  const lines = text.split('\n');
  const font = labelFont(fontSize);
  const width = Math.max(0, ...lines.map((line) => measureTextWidth(line, font, fontSize)));
  const lineHeight = fontSize * LINE_HEIGHT;
  return { lines, width, height: lines.length * lineHeight, lineHeight };
}

// ---- Sizes and shapes ----

/** Space between a callout's bubble edge and its text. */
export const calloutPadding = (fontSize: number) => fontSize * 0.5;

/** Radius of a step's circle. Big enough for a two-digit number. */
export const stepRadius = (fontSize: number) => fontSize * 0.9;

/** Where the text of a text box or callout starts (top-left of the first line). */
export function textOrigin(annotation: TextualAnnotation): Point {
  if (annotation.kind === 'text') return { x: annotation.x, y: annotation.y };
  const padding = calloutPadding(annotation.fontSize);
  return { x: annotation.x + padding, y: annotation.y + padding };
}

/**
 * The label's main box: the text's extent for text, the bubble (without the tail) for
 * callouts, and the circle's bounding square for steps. Empty text still gets a small
 * box so the text field has somewhere to be while typing.
 */
export function labelBox(annotation: LabelAnnotation): Box {
  if (annotation.kind === 'step') {
    const radius = stepRadius(annotation.fontSize);
    return { x: annotation.x - radius, y: annotation.y - radius, width: radius * 2, height: radius * 2 };
  }
  const layout = layoutText(annotation.text, annotation.fontSize);
  if (annotation.kind === 'text') {
    return { x: annotation.x, y: annotation.y, width: Math.max(layout.width, annotation.fontSize * 0.5), height: layout.height };
  }
  const padding = calloutPadding(annotation.fontSize);
  return {
    x: annotation.x,
    y: annotation.y,
    width: Math.max(layout.width, annotation.fontSize) + padding * 2,
    height: layout.height + padding * 2,
  };
}

/** Corner radius of a callout bubble. */
export function calloutCornerRadius(box: Box, fontSize: number): number {
  return Math.min(fontSize * 0.4, box.width / 2, box.height / 2);
}

/**
 * The tail of a callout as a triangle: two base points inside the bubble, around its
 * centre, and the tip. Drawn in the bubble's colour, the part inside the bubble merges
 * with it, so only the pointer sticking out shows.
 */
export function calloutTail(annotation: CalloutAnnotation): [Point, Point, Point] {
  const box = labelBox(annotation);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const dx = annotation.tail.x - center.x;
  const dy = annotation.tail.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  // Unit vector at right angles to the tail's direction.
  const perpendicular = { x: -dy / length, y: dx / length };
  const halfWidth = Math.min(annotation.fontSize * 0.6, box.width / 3, box.height / 3);
  return [
    { x: center.x + perpendicular.x * halfWidth, y: center.y + perpendicular.y * halfWidth },
    { x: annotation.tail.x, y: annotation.tail.y },
    { x: center.x - perpendicular.x * halfWidth, y: center.y - perpendicular.y * halfWidth },
  ];
}

/** Space between a framed text box's text and its frame. */
export const textFramePadding = (fontSize: number) => fontSize * 0.3;

/** Whether a text box is drawn with a frame: a fill, an outline, or both (TASK-32).
 * Text boxes from before TASK-32 have neither and show just their letters. */
export function hasTextFrame(annotation: TextAnnotation): boolean {
  const style = styleOf(annotation);
  return style.fillColor !== undefined || style.strokeWidth > 0;
}

/** The frame of a text box: its text's box with some padding around it. */
export function textFrame(annotation: TextAnnotation): Box {
  const box = labelBox(annotation);
  const padding = textFramePadding(annotation.fontSize);
  return { x: box.x - padding, y: box.y - padding, width: box.width + padding * 2, height: box.height + padding * 2 };
}

/** Smallest box containing the whole label, including a callout's tail and a text box's frame. */
export function labelBounds(annotation: LabelAnnotation): Box {
  const box = labelBox(annotation);
  if (annotation.kind === 'text') {
    if (!hasTextFrame(annotation)) return box;
    const frame = textFrame(annotation);
    const half = styleOf(annotation).strokeWidth / 2;
    return { x: frame.x - half, y: frame.y - half, width: frame.width + half * 2, height: frame.height + half * 2 };
  }
  if (annotation.kind !== 'callout') return box;
  const left = Math.min(box.x, annotation.tail.x);
  const top = Math.min(box.y, annotation.tail.y);
  const right = Math.max(box.x + box.width, annotation.tail.x);
  const bottom = Math.max(box.y + box.height, annotation.tail.y);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// ---- Hit testing, handles, moving ----

const insideBox = (point: Point, box: Box, slack: number) =>
  point.x >= box.x - slack &&
  point.x <= box.x + box.width + slack &&
  point.y >= box.y - slack &&
  point.y <= box.y + box.height + slack;

/** Which side of the line a→b the point lies on (the sign of a cross product). */
const side = (point: Point, a: Point, b: Point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);

function insideTriangle(point: Point, [a, b, c]: [Point, Point, Point]): boolean {
  const s1 = side(point, a, b);
  const s2 = side(point, b, c);
  const s3 = side(point, c, a);
  const hasNegative = s1 < 0 || s2 < 0 || s3 < 0;
  const hasPositive = s1 > 0 || s2 > 0 || s3 > 0;
  return !(hasNegative && hasPositive);
}

/**
 * Labels are solid, so they are hit anywhere inside (unlike rectangles, which are hit
 * on their outline): text anywhere in its box, a callout in its bubble or tail, a step
 * in its circle. `tolerance` is extra slack in image pixels.
 */
export function hitTestLabel(annotation: LabelAnnotation, point: Point, tolerance: number): boolean {
  if (annotation.kind === 'step') {
    return Math.hypot(point.x - annotation.x, point.y - annotation.y) <= stepRadius(annotation.fontSize) + tolerance;
  }
  if (annotation.kind === 'text') return insideBox(point, labelBounds(annotation), tolerance);
  if (insideBox(point, labelBox(annotation), tolerance)) return true;
  const triangle = calloutTail(annotation);
  if (insideTriangle(point, triangle)) return true;
  return distanceToSegment(point, triangle[0], triangle[1]) <= tolerance || distanceToSegment(point, triangle[1], triangle[2]) <= tolerance;
}

/** A callout's only handle is the tip of its tail. Text and steps are sized by font size. */
export function labelHandles(annotation: LabelAnnotation): { handle: 'tail'; point: Point }[] {
  return annotation.kind === 'callout' ? [{ handle: 'tail', point: annotation.tail }] : [];
}

export function moveLabel<T extends LabelAnnotation>(annotation: T, dx: number, dy: number): T {
  const moved = { ...annotation, x: annotation.x + dx, y: annotation.y + dy };
  if (moved.kind === 'callout') moved.tail = { x: moved.tail.x + dx, y: moved.tail.y + dy };
  return moved;
}

/** The callout with its tail tip dragged to `point`. Other labels have no handles. */
export function moveTail<T extends LabelAnnotation>(annotation: T, point: Point): T {
  return annotation.kind === 'callout' ? { ...annotation, tail: { ...point } } : annotation;
}

// ---- Creating labels ----

/** A new text box whose first line is vertically centred on the clicked point. */
export function newTextAt(template: TextAnnotation, point: Point): TextAnnotation {
  return { ...template, x: point.x, y: point.y - (template.fontSize * LINE_HEIGHT) / 2 };
}

/** A new step centred on the clicked point. */
export function newStepAt(template: StepAnnotation, point: Point): StepAnnotation {
  return { ...template, x: point.x, y: point.y };
}

/**
 * A callout pointing at `target`. When the user dragged, the bubble's first line is
 * centred vertically on where they let go (`bubblePoint`); a plain click puts the
 * bubble up and to the right of the target.
 */
export function newCallout(template: CalloutAnnotation, target: Point, bubblePoint?: Point): CalloutAnnotation {
  const padding = calloutPadding(template.fontSize);
  const lineMiddle = padding + (template.fontSize * LINE_HEIGHT) / 2;
  const anchor = bubblePoint ?? { x: target.x + template.fontSize * 2, y: target.y - template.fontSize * 3 };
  // When dragging leftwards, let the bubble end at the pointer instead of starting there.
  const draggedLeft = bubblePoint !== undefined && bubblePoint.x < target.x;
  const width = labelBox(template).width;
  return {
    ...template,
    x: draggedLeft ? anchor.x - width : anchor.x,
    y: anchor.y - lineMiddle,
    tail: { ...target },
  };
}

// ---- Step numbers ----

/**
 * Numbers the steps 1, 2, 3, ... in document order (the order they were created,
 * since moving or restyling keeps an annotation's place in the list). The numbers are
 * derived every time rather than stored, so deleting step 2 makes step 3 the new 2,
 * and undoing the delete brings the old numbers back, with nothing to keep in sync.
 */
export function stepNumbers(annotations: readonly Annotation[]): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const annotation of annotations) {
    if (annotation.kind === 'step') numbers.set(annotation.id, numbers.size + 1);
  }
  return numbers;
}
// Black or white for text on a colour; it lives in model.ts, which needs it for old styles.
export { contrastingTextColor } from './model.ts';
