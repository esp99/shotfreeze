// Mouse and pen input on the canvas: drawing, selecting, moving, resizing, cropping,
// panning, the cursor, and the wheel.
import { containsPoint, cropFromDrag, cropHandleAt, fullImageBox, moveCrop, resizeCrop, sameBox } from './crop.ts';
import { ui } from './dom.ts';
import { commitEdit, select } from './edits.ts';
import {
  type BoxHandle,
  type Handle,
  annotationAt,
  annotationFromDrag,
  handleAt,
  isTooSmall,
  resizeAnnotation,
} from './geometry.ts';
import * as labelTools from './label-tools.ts';
import { type Annotation, type Point, addAnnotation, findAnnotation, isBoxKind, newAnnotationId, normalizeBox, replaceAnnotation } from './model.ts';
import { idsTouching, moveAnnotations, sameIds, toggleId, unionIds } from './selection.ts';
import {
  CLICK_TOLERANCE,
  type DrawingTool,
  type Gesture,
  HANDLE_SIZE,
  MINIMUM_DRAW_SIZE,
  appliedCrop,
  onlySelectedAnnotation,
  pixelRatio,
  state,
  toolStyle,
} from './state.ts';
import { editTextAt, finishTextEdit, placeLabel } from './text-editing.ts';
import { setTool } from './toolbar.ts';
import { imagePoint, pan, requestRender, screenPoint, toImageDistance, zoomTo } from './view.ts';
import { zoomLevel } from './viewport.ts';

const { canvas } = ui;

/** The handle under the pointer, if any. A group has no handles: it cannot be resized. */
function selectedHandleAt(point: Point): Handle | undefined {
  const selected = onlySelectedAnnotation();
  return selected ? handleAt(selected, point, toImageDistance(HANDLE_SIZE / 2 + 2)) : undefined;
}

/** The annotation under the pointer. Annotations hidden by the crop cannot be picked. */
function visibleAnnotationAt(point: Point): Annotation | undefined {
  if (!containsPoint(appliedCrop(), point)) return undefined;
  return annotationAt(state.history.present.annotations, point, toImageDistance(CLICK_TOLERANCE));
}

/** The crop handle under the pointer while the Crop tool is active. */
function cropHandleUnder(point: Point): BoxHandle | undefined {
  return state.cropEdit ? cropHandleAt(state.cropEdit, point, toImageDistance(HANDLE_SIZE / 2 + 2)) : undefined;
}

/** Whether pressing at `point` would move the crop rectangle (rather than draw a new one). */
function canMoveCropAt(point: Point): boolean {
  const { cropEdit } = state;
  return cropEdit !== null && containsPoint(cropEdit, point) && !sameBox(cropEdit, fullImageBox(state.imageSize));
}

function newAnnotationTemplate(kind: DrawingTool): Annotation {
  // The explicit style for this kind (lines and arrows, for example, carry no fill).
  const style = toolStyle(kind);
  if (isBoxKind(kind)) return { id: newAnnotationId(), kind, x: 0, y: 0, width: 0, height: 0, style };
  return { id: newAnnotationId(), kind, start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, style };
}

/**
 * Updates the shape being resized or drawn for the pointer at `point` (image pixels).
 * `constrain` is whether Shift is held: lines and arrows snap to 45 degrees, rectangles
 * and ellipses become squares and circles.
 */
function updateShapeGesture(point: Point, constrain: boolean) {
  const { gesture } = state;
  if (gesture?.kind === 'resize') {
    gesture.last = point;
    state.draft = replaceAnnotation(state.history.present, resizeAnnotation(gesture.original, gesture.handle, point, constrain));
  } else if (gesture?.kind === 'draw') {
    gesture.last = point;
    state.draft = addAnnotation(state.history.present, annotationFromDrag(gesture.template, gesture.start, point, constrain));
  } else {
    return;
  }
  requestRender();
}

/** Pressing or releasing Shift mid-drag reshapes at once, without waiting for the mouse to move. */
export function shiftChanged(held: boolean) {
  const { gesture } = state;
  if ((gesture?.kind === 'resize' || gesture?.kind === 'draw') && gesture.last) updateShapeGesture(gesture.last, held);
}

function startGesture(event: PointerEvent, next: Gesture) {
  state.gesture = { ...next, pointerId: event.pointerId };
  canvas.setPointerCapture(event.pointerId);
  updateCursor(null);
}

function pointerDown(event: PointerEvent) {
  if (state.gesture || !state.image) return;
  // Clicking outside the text being typed finishes it, and does nothing else.
  if (state.textEdit) {
    finishTextEdit();
    return;
  }
  // A colour still being previewed becomes a real edit before anything else happens.
  if (state.draft) commitEdit(state.draft);

  const wantsPan = event.button === 1 || (event.button === 0 && (state.spaceHeld || state.readOnly));
  if (wantsPan) {
    event.preventDefault();
    startGesture(event, { kind: 'pan', last: screenPoint(event) });
    return;
  }
  if (event.button !== 0) return;

  const point = imagePoint(event);
  const { tool, cropEdit } = state;
  if (tool === 'crop') {
    if (!cropEdit) return;
    const cropHandle = cropHandleUnder(point);
    if (cropHandle) startGesture(event, { kind: 'crop-resize', original: cropEdit, handle: cropHandle });
    else if (canMoveCropAt(point)) startGesture(event, { kind: 'crop-move', original: cropEdit, start: point });
    else startGesture(event, { kind: 'crop-draw', original: cropEdit, start: point });
    return;
  }
  const handle = selectedHandleAt(point);
  const selected = onlySelectedAnnotation();
  if (handle && selected) {
    startGesture(event, { kind: 'resize', original: selected, handle, start: point });
    return;
  }
  if (labelTools.isLabelTool(tool)) {
    const template = labelTools.newLabelTemplate(tool, toolStyle(tool), state.defaultFontSize);
    startGesture(event, { kind: 'place', template, start: point, dragged: false });
    return;
  }
  if (tool !== 'select') {
    select([]);
    startGesture(event, { kind: 'draw', template: newAnnotationTemplate(tool), start: point });
    return;
  }
  const hit = visibleAnnotationAt(point);
  if (hit) {
    pressAnnotation(event, hit, point);
  } else {
    // Dragging the empty canvas draws a marquee. With Shift it adds to the selection.
    if (!event.shiftKey) select([]);
    startGesture(event, { kind: 'marquee', start: point, end: point, before: state.selectedIds });
  }
}

/**
 * Pressing an annotation with Select. An unselected one is selected at once (with Shift,
 * added) and can be dragged straight away. Pressing one that is already selected may
 * start dragging the whole group, so the selection only changes if the button is released
 * without dragging: Shift+click then removes it, and a plain click leaves only it selected.
 */
function pressAnnotation(event: PointerEvent, hit: Annotation, point: Point) {
  const before = state.selectedIds;
  let ifClicked: readonly string[] | undefined;
  if (!before.includes(hit.id)) select(event.shiftKey ? [...before, hit.id] : [hit.id]);
  else if (event.shiftKey) ifClicked = toggleId(before, hit.id);
  else if (before.length > 1) ifClicked = [hit.id];
  startGesture(event, { kind: 'move', ids: state.selectedIds, start: point, ifClicked, dragged: false });
}

/** Whether the pointer has moved far enough from `start` to count as a drag, not a click. */
const isDrag = (start: Point, point: Point) =>
  Math.hypot(point.x - start.x, point.y - start.y) >= toImageDistance(MINIMUM_DRAW_SIZE);

/** Selects what the marquee touches so far, so the selection shows while dragging. */
function updateMarquee(gesture: Gesture & { kind: 'marquee' }, point: Point) {
  gesture.end = point;
  const { start, before } = gesture;
  const box = normalizeBox({ x: start.x, y: start.y, width: point.x - start.x, height: point.y - start.y });
  // A click on empty canvas with a slightly shaky hand selects nothing.
  const touched = isDrag(start, point) ? idsTouching(state.history.present.annotations, box, appliedCrop()) : [];
  const ids = unionIds(before, touched);
  if (!sameIds(ids, state.selectedIds)) select(ids);
}

/** Esc while dragging a marquee: back to the selection from before. Returns whether there was one. */
export function cancelMarquee(): boolean {
  const { gesture } = state;
  if (gesture?.kind !== 'marquee') return false;
  state.gesture = null;
  if (canvas.hasPointerCapture(gesture.pointerId)) canvas.releasePointerCapture(gesture.pointerId);
  select(gesture.before);
  updateCursor(null);
  return true;
}

function pointerMove(event: PointerEvent) {
  const { gesture } = state;
  if (!gesture || event.pointerId !== gesture.pointerId) {
    updateCursor(event);
    return;
  }
  const point = imagePoint(event);
  switch (gesture.kind) {
    case 'pan': {
      const now = screenPoint(event);
      pan(now.x - gesture.last.x, now.y - gesture.last.y);
      gesture.last = now;
      return;
    }
    case 'move':
      // Where a click also means something, a tiny movement must not count as dragging.
      gesture.dragged ||= gesture.ifClicked === undefined || isDrag(gesture.start, point);
      if (!gesture.dragged) return;
      state.draft = moveAnnotations(state.history.present, gesture.ids, point.x - gesture.start.x, point.y - gesture.start.y);
      break;
    case 'marquee':
      updateMarquee(gesture, point);
      break;
    case 'resize':
    case 'draw':
      updateShapeGesture(point, event.shiftKey);
      return;
    case 'place':
      // Only callouts are dragged: from the point to point at, to where the bubble goes.
      gesture.dragged ||= isDrag(gesture.start, point);
      if (gesture.template.kind === 'callout' && gesture.dragged) {
        state.draft = addAnnotation(state.history.present, labelTools.calloutPreview(gesture.template, gesture.start, point));
      }
      break;
    case 'crop-resize':
      state.cropEdit = resizeCrop(gesture.original, gesture.handle, point, state.imageSize);
      break;
    case 'crop-move':
      state.cropEdit = moveCrop(gesture.original, point.x - gesture.start.x, point.y - gesture.start.y, state.imageSize);
      break;
    case 'crop-draw':
      // A press without a real drag keeps the current crop rectangle.
      state.cropEdit = isDrag(gesture.start, point) ? cropFromDrag(gesture.start, point, state.imageSize) : gesture.original;
      break;
  }
  requestRender();
}

const isShiftClick = (event: PointerEvent, start: Point) =>
  event.shiftKey && state.tool === 'select' && !isDrag(start, imagePoint(event));

function endGesture(event: PointerEvent, cancelled: boolean) {
  if (!state.gesture || event.pointerId !== state.gesture.pointerId) return;
  const finished = state.gesture;
  state.gesture = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);

  if (finished.kind === 'place') {
    state.draft = null;
    if (!cancelled) placeLabel(finished.template, finished.start, imagePoint(event), finished.dragged);
  } else if (finished.kind === 'crop-resize' || finished.kind === 'crop-move' || finished.kind === 'crop-draw') {
    // The crop rectangle stays adjustable until it is applied (see applyCrop in toolbar.ts).
    if (cancelled) state.cropEdit = finished.original;
  } else if (finished.kind === 'marquee') {
    if (cancelled) select(finished.before);
  } else if (!cancelled && finished.kind === 'move' && finished.ifClicked && !finished.dragged) {
    select(finished.ifClicked);
  } else if (!cancelled && finished.kind === 'resize' && isShiftClick(event, finished.start)) {
    // Shift+click on a handle is meant for the annotation under it, not as a resize.
    state.draft = null;
    const hit = visibleAnnotationAt(finished.start);
    if (hit) select(toggleId(state.selectedIds, hit.id));
  } else if (cancelled || !state.draft) {
    state.draft = null;
  } else if (finished.kind === 'draw') {
    const drawn = findAnnotation(state.draft, finished.template.id);
    if (drawn && !isTooSmall(drawn, toImageDistance(MINIMUM_DRAW_SIZE))) {
      commitEdit(state.draft);
      select([drawn.id]);
    } else {
      state.draft = null;
    }
  } else {
    commitEdit(state.draft);
  }
  updateCursor(event);
  requestRender();
}

const RESIZE_CURSORS: Record<string, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  start: 'move',
  end: 'move',
  tail: 'move',
};

export function updateCursor(event: PointerEvent | null) {
  const { tool, gesture, image } = state;
  let cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  if (gesture) {
    switch (gesture.kind) {
      case 'pan':
        cursor = 'grabbing';
        break;
      case 'resize':
      case 'crop-resize':
        cursor = RESIZE_CURSORS[gesture.handle];
        break;
      case 'move':
      case 'crop-move':
        cursor = 'move';
        break;
      default:
        cursor = 'crosshair';
    }
  } else if (state.spaceHeld || state.readOnly) {
    cursor = 'grab';
  } else if (event && image && tool === 'crop') {
    const point = imagePoint(event);
    const handle = cropHandleUnder(point);
    if (handle) cursor = RESIZE_CURSORS[handle];
    else if (canMoveCropAt(point)) cursor = 'move';
  } else if (event && image) {
    const point = imagePoint(event);
    const handle = selectedHandleAt(point);
    if (handle) cursor = RESIZE_CURSORS[handle];
    else if (tool === 'select' && visibleAnnotationAt(point)) cursor = 'move';
  }
  canvas.style.cursor = cursor;
}

/** Wheel scrolls the view; Ctrl+wheel (and touchpad pinch, which arrives as Ctrl+wheel)
 * zooms around the pointer. */
function wheel(event: WheelEvent) {
  event.preventDefault();
  if (!state.image) return;
  // Mouse wheels may report lines instead of pixels.
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
  if (event.ctrlKey) {
    const factor = Math.exp(-event.deltaY * unit * 0.002);
    zoomTo(zoomLevel(state.viewport, pixelRatio()) * factor, screenPoint(event));
  } else if (event.shiftKey && event.deltaX === 0) {
    pan(-event.deltaY * unit, 0);
  } else {
    pan(-event.deltaX * unit, -event.deltaY * unit);
  }
}

export function installPointerInput() {
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerup', (event) => endGesture(event, false));
  canvas.addEventListener('pointercancel', (event) => endGesture(event, true));
  // Double-clicking while cropping applies the crop, like Enter.
  canvas.addEventListener('dblclick', () => {
    if (state.tool === 'crop' && !state.gesture) setTool('select');
  });
  // Stop the middle button from starting the browser's auto-scroll.
  canvas.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault();
  });
  // `passive: false` is needed to stop the page itself from zooming.
  canvas.addEventListener('wheel', wheel, { passive: false });
  // Double-clicking a text box or callout with Select edits its text. This listener runs
  // after the crop one above, as before the split.
  canvas.addEventListener('dblclick', (event) => {
    // With Shift, the two clicks only add to and remove from the selection.
    if (!event.shiftKey) editTextAt(imagePoint(event));
  });
}
