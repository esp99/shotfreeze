// Draws annotations onto a 2D canvas context whose transform maps image pixels to the
// canvas. Kept separate from the editor page so export (TASK-14) can draw the same
// shapes onto a full-resolution canvas and get exactly what the editor shows.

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
  type CalloutAnnotation,
  type LabelAnnotation,
  type Point,
  type StepAnnotation,
  type TextualAnnotation,
  isBoxAnnotation,
  isLabelAnnotation,
} from './model.ts';

/**
 * Draws one annotation. A step drawn on its own cannot know its number (that depends
 * on the other steps), so it shows 1; use `drawAnnotations` to draw a whole document.
 */
export function drawAnnotation(context: CanvasRenderingContext2D, annotation: Annotation): void {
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
    // kind === 'rectangle' (the only box kind so far).
    context.lineJoin = 'miter';
    context.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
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

export function drawAnnotations(context: CanvasRenderingContext2D, annotations: readonly Annotation[]): void {
  // Steps are numbered by their order in the document (see stepNumbers in labels.ts).
  const numbers = stepNumbers(annotations);
  for (const annotation of annotations) {
    if (annotation.kind === 'step') drawLabel(context, annotation, numbers.get(annotation.id) ?? 1);
    else drawAnnotation(context, annotation);
  }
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
