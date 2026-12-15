// Drawing the canvas, zoom and pan, and converting pointer positions to image pixels.
import { cropHandlePositions, fullImageBox } from './crop.ts';
import { ui } from './dom.ts';
import { annotationBounds, handlePositions } from './geometry.ts';
import * as labelTools from './label-tools.ts';
import { type Annotation, type Box, type Point, isBoxAnnotation, normalizeBox } from './model.ts';
import { drawAnnotations } from './render.ts';
import { HANDLE_SIZE, appliedCrop, currentDocument, focusRegion, pixelRatio, selectedAnnotations, state } from './state.ts';
import { placeTextField } from './text-editing.ts';
import {
  type Size,
  fitViewportToRegion,
  imageToScreen,
  panBy,
  screenToImage,
  steppedZoom,
  viewportAtZoomOnRegion,
  zoomAt,
  zoomLevel,
} from './viewport.ts';

const { canvas, context, stage } = ui;

let renderQueued = false;

export function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

/** In fit mode, fits the view to what should be shown (see `focusRegion`). */
export function refitIfFitting() {
  if (state.fitMode) state.viewport = fitViewportToRegion(focusRegion(), viewSize(), pixelRatio());
}

/** Matches the canvas's pixel buffer to its on-screen size in device pixels, so the
 * drawing stays sharp on scaled displays (one canvas pixel per screen pixel). */
export function resizeCanvas() {
  const ratio = pixelRatio();
  const view = viewSize();
  const width = Math.max(1, Math.round(view.width * ratio));
  const height = Math.max(1, Math.round(view.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  refitIfFitting();
  requestRender();
}

/**
 * The stage's size in CSS pixels, with fractions. On a scaled display the stage can be,
 * say, 546.67 CSS pixels high (820 device pixels); `clientHeight` would round that to
 * 547, the canvas buffer would get 821 rows, and the browser would squeeze them into
 * 820, blurring the image slightly even at 100%.
 */
const viewSize = (): Size => {
  const box = stage.getBoundingClientRect();
  return { width: box.width, height: box.height };
};

function render() {
  const { image, viewport } = state;
  const ratio = pixelRatio();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!image) return;

  // Image space to device pixels. Rounding the offset to whole device pixels keeps the
  // image's pixels aligned with the screen's at 100%, so the capture is not blurred.
  const scale = viewport.scale * ratio;
  context.setTransform(scale, 0, 0, scale, Math.round(viewport.offsetX * ratio), Math.round(viewport.offsetY * ratio));
  // Smooth when shrinking; show crisp, square pixels from 100% upwards.
  context.imageSmoothingEnabled = scale < 1;
  context.imageSmoothingQuality = 'high';

  // Outside the Crop tool only the cropped area is shown, exactly as it will be exported.
  // While cropping, the whole image is shown and the outside is darkened afterwards.
  const visible = state.tool === 'crop' ? fullImageBox(state.imageSize) : appliedCrop();
  context.save();
  context.shadowColor = 'rgba(0, 0, 0, 0.25)';
  context.shadowBlur = 6 * ratio;
  context.fillStyle = '#fff';
  context.fillRect(visible.x, visible.y, visible.width, visible.height);
  context.restore();
  context.save();
  // Everything drawn until `restore()` is cut off at the visible rectangle.
  context.beginPath();
  context.rect(visible.x, visible.y, visible.width, visible.height);
  context.clip();
  context.drawImage(image, 0, 0);
  // The original is passed along so blur and pixelate can read its pixels.
  drawAnnotations(context, currentDocument().annotations, image);
  context.restore();

  // Selection outline, handles, and the crop frame are drawn in CSS pixels so they keep
  // their size at any zoom.
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const selected = selectedAnnotations();
  for (const annotation of selected) drawSelection(annotation, selected.length === 1);
  if (state.gesture?.kind === 'marquee') drawMarquee(state.gesture.start, state.gesture.end);
  placeTextField();
  if (state.tool === 'crop' && state.cropEdit) drawCropFrame(state.cropEdit);

  ui.zoomLabel.textContent = `${Math.round(zoomLevel(viewport, ratio) * 100)}%`;
}

/** Space between a line or arrow and its outline in a group, in CSS pixels. */
const GROUP_OUTLINE_GAP = 4;

/** Marks a selected annotation. Handles are only shown when it is the only one; in a group
 * a line or arrow, which otherwise shows just its handles, gets an outline instead. */
function drawSelection(annotation: Annotation, withHandles: boolean) {
  const { viewport } = state;
  context.save();
  context.lineWidth = 1;
  // Labels are outlined by their box (a callout's bubble, without the tail).
  const outline = labelTools.selectionOutline(annotation) ?? (isBoxAnnotation(annotation) || !withHandles ? annotationBounds(annotation) : null);
  if (outline) {
    const bounds = outline;
    const topLeft = imageToScreen(viewport, bounds);
    const bottomRight = imageToScreen(viewport, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    if ('start' in annotation) {
      topLeft.x -= GROUP_OUTLINE_GAP;
      topLeft.y -= GROUP_OUTLINE_GAP;
      bottomRight.x += GROUP_OUTLINE_GAP;
      bottomRight.y += GROUP_OUTLINE_GAP;
    }
    context.setLineDash([4, 3]);
    context.strokeStyle = '#0969da';
    context.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
    context.setLineDash([]);
  }
  for (const { point } of withHandles ? handlePositions(annotation) : []) {
    const { x, y } = imageToScreen(viewport, point);
    context.fillStyle = '#fff';
    context.strokeStyle = '#0969da';
    context.fillRect(x - HANDLE_SIZE / 2, y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    context.strokeRect(x - HANDLE_SIZE / 2 + 0.5, y - HANDLE_SIZE / 2 + 0.5, HANDLE_SIZE - 1, HANDLE_SIZE - 1);
  }
  context.restore();
}

/** The rectangle being dragged out to select annotations (corners in image pixels). */
function drawMarquee(start: Point, end: Point) {
  const from = imageToScreen(state.viewport, start);
  const to = imageToScreen(state.viewport, end);
  const box = normalizeBox({ x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y });
  context.save();
  context.fillStyle = 'rgba(9, 105, 218, 0.12)';
  context.strokeStyle = '#0969da';
  context.lineWidth = 1;
  context.fillRect(box.x, box.y, box.width, box.height);
  context.strokeRect(box.x, box.y, box.width, box.height);
  context.restore();
}

/** Darkens the image outside the crop rectangle and draws its frame, handles, and size. */
function drawCropFrame(crop: Box) {
  const { viewport, imageSize } = state;
  const imageTopLeft = imageToScreen(viewport, { x: 0, y: 0 });
  const imageBottomRight = imageToScreen(viewport, { x: imageSize.width, y: imageSize.height });
  const topLeft = imageToScreen(viewport, crop);
  const bottomRight = imageToScreen(viewport, { x: crop.x + crop.width, y: crop.y + crop.height });
  const width = bottomRight.x - topLeft.x;
  const height = bottomRight.y - topLeft.y;
  context.save();
  // Two rectangles filled with the even-odd rule paint the image minus the crop: a frame.
  context.beginPath();
  context.rect(imageTopLeft.x, imageTopLeft.y, imageBottomRight.x - imageTopLeft.x, imageBottomRight.y - imageTopLeft.y);
  context.rect(topLeft.x, topLeft.y, width, height);
  context.fillStyle = 'rgba(0, 0, 0, 0.55)';
  context.fill('evenodd');

  context.lineWidth = 1;
  context.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  context.strokeRect(topLeft.x - 0.5, topLeft.y - 0.5, width + 1, height + 1);
  context.strokeStyle = '#fff';
  context.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, Math.max(0, width - 1), Math.max(0, height - 1));

  for (const { point } of cropHandlePositions(crop)) {
    const { x, y } = imageToScreen(viewport, point);
    context.fillStyle = '#fff';
    context.strokeStyle = '#0969da';
    context.fillRect(x - HANDLE_SIZE / 2, y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    context.strokeRect(x - HANDLE_SIZE / 2 + 0.5, y - HANDLE_SIZE / 2 + 0.5, HANDLE_SIZE - 1, HANDLE_SIZE - 1);
  }

  // The crop's size in image pixels, which is also the exported size.
  const label = `${crop.width} × ${crop.height}`;
  context.font = '12px "Segoe UI", system-ui, sans-serif';
  const labelWidth = context.measureText(label).width + 10;
  const labelY = topLeft.y >= 24 ? topLeft.y - 22 : topLeft.y + 6;
  context.fillStyle = 'rgba(0, 0, 0, 0.7)';
  context.fillRect(topLeft.x, labelY, labelWidth, 18);
  context.fillStyle = '#fff';
  context.textBaseline = 'middle';
  context.fillText(label, topLeft.x + 5, labelY + 9);
  context.restore();
}

// ---- Zoom and pan ----

export function fitToWindow() {
  state.fitMode = true;
  state.viewport = fitViewportToRegion(focusRegion(), viewSize(), pixelRatio());
  requestRender();
}

export function actualSize() {
  state.fitMode = false;
  state.viewport = viewportAtZoomOnRegion(focusRegion(), viewSize(), pixelRatio(), 1);
  requestRender();
}

export function zoomTo(zoom: number, anchor: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) {
  state.fitMode = false;
  state.viewport = zoomAt(state.viewport, pixelRatio(), zoom, anchor);
  requestRender();
}

export function zoomStep(direction: 1 | -1) {
  zoomTo(steppedZoom(zoomLevel(state.viewport, pixelRatio()), direction));
}

export function pan(dx: number, dy: number) {
  state.fitMode = false;
  state.viewport = panBy(state.viewport, dx, dy);
  requestRender();
}

// ---- Pointer positions ----

/** Pointer position in CSS pixels relative to the canvas. */
export function screenPoint(event: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

export const imagePoint = (event: MouseEvent) => screenToImage(state.viewport, screenPoint(event));
/** A distance in CSS pixels, converted to image pixels at the current zoom. */
export const toImageDistance = (cssPixels: number) => cssPixels / state.viewport.scale;

// ---- Setup ----

/** Keeps the canvas matched to the window's size and display scaling. */
export function installViewWatchers() {
  new ResizeObserver(resizeCanvas).observe(stage);
  // The stage never scrolls (panning moves the drawing instead), but the browser would
  // scroll it to keep the text field's caret in view when typing near the window's edge.
  stage.addEventListener('scroll', () => {
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
  });
  watchPixelRatio();
}

/** Re-renders when the window moves to a monitor with a different scale factor. */
function watchPixelRatio() {
  const query = window.matchMedia(`(resolution: ${pixelRatio()}dppx)`);
  query.addEventListener(
    'change',
    () => {
      resizeCanvas();
      watchPixelRatio();
    },
    { once: true },
  );
}
