// Draws annotations onto a 2D canvas context whose transform maps image pixels to the
// canvas. Kept separate from the editor page so export (TASK-14) can draw the same
// shapes onto a full-resolution canvas and get exactly what the editor shows.

import { arrowGeometry } from './geometry.ts';
import { type Annotation, isBoxAnnotation } from './model.ts';

export function drawAnnotation(context: CanvasRenderingContext2D, annotation: Annotation): void {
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

/**
 * Draws every annotation in order. `source` is the original image; blur and pixelate
 * (TASK-13) read its pixels. Export (export.ts) passes it already.
 */
export function drawAnnotations(
  context: CanvasRenderingContext2D,
  annotations: readonly Annotation[],
  source?: CanvasImageSource,
): void {
  void source; // not used until TASK-13
  for (const annotation of annotations) drawAnnotation(context, annotation);
}
