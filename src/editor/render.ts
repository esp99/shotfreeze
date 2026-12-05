// Draws annotations onto a 2D canvas context whose transform maps image pixels to the
// canvas. Kept separate from the editor page so export (TASK-14) can draw the same
// shapes onto a full-resolution canvas and get exactly what the editor shows.

import { arrowGeometry } from './geometry.ts';
import { type Annotation, isBoxAnnotation, isFilled } from './model.ts';

export function drawAnnotation(context: CanvasRenderingContext2D, annotation: Annotation): void {
  const { color, strokeWidth } = annotation.style;
  context.save();
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = strokeWidth;
  context.lineJoin = 'round';
  context.lineCap = 'round';

  if (isBoxAnnotation(annotation)) {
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
