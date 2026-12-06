// Capture overlay: one of these pages covers each monitor during a capture.
//
// The page shows the monitor's frozen frame and lets the user drag out a region.
// Everything is tracked in frame pixels (the monitor's physical pixels). The window is
// exactly as large as the monitor, so one frame pixel is one device pixel on screen,
// whatever the display scaling. Mouse positions arrive in CSS pixels and are converted
// with `framePixelsPerCssPixel()`.
//
// Hovering highlights the window under the pointer (with Ctrl held, the control under it)
// and a click captures it; Shift-click turns it into an adjustable selection instead.
// Releasing the mouse after a drag captures right away. Holding Shift while releasing keeps the
// selection on screen with handles for adjusting; Enter or a double-click then
// captures. F captures the whole monitor under the pointer and A all monitors as one
// image. Esc steps back: it drops a selection being dragged or adjusted and returns to
// choosing on the same frozen screen; with nothing selected it cancels the capture.
//
// S switches to scrolling capture: the next window click or dragged area is captured
// while the app scrolls it (`scroll_capture.rs`) instead of as a still image. With an
// adjustable selection on screen, S starts the scrolling capture of it right away.
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

/** A rectangle in physical desktop pixels (the primary monitor's top-left is 0,0). */
interface DesktopRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ScreenWindow {
  title: string;
  bounds: DesktopRect;
  controls: DesktopRect[];
}

interface OverlayFrame {
  sessionId: number;
  width: number;
  height: number;
  scaleFactor: number;
  /** This monitor's top-left corner in desktop pixels. */
  x: number;
  y: number;
  frameUrl: string;
  /** Every window on screen when the capture started, topmost first. */
  windows: ScreenWindow[];
}

/** The window (or control inside it) that a click would capture. */
interface HoverTarget {
  sessionId: number;
  window: number;
  control: number | null;
  bounds: DesktopRect;
}

/** Inclusive pixel bounds: a 1×1 selection has left === right. */
interface Selection {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface PixelPoint {
  x: number;
  y: number;
}

type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type Mode =
  | { kind: 'idle' }
  | { kind: 'drawing'; anchor: PixelPoint; startClientX: number; startClientY: number; moved: boolean }
  | { kind: 'adjusting' }
  | { kind: 'moving'; start: PixelPoint; original: Selection }
  // `grabOffset` is the distance from the pointer to the edges being dragged, so the
  // edge doesn't jump by a pixel when the handle is grabbed slightly off-centre.
  | { kind: 'resizing'; handle: Handle; grabOffset: PixelPoint };

const ACCENT = '#2b7bff';
const DIM = 'rgba(0, 0, 0, 0.4)';
/** Moving the mouse less than this (in CSS pixels) before releasing counts as a click. */
const DRAG_THRESHOLD = 4;
const HANDLE_SIZE = 8; // CSS pixels
const LOUPE_CSS_SIZE = 132;
const LOUPE_PIXELS = 11; // frame pixels shown across the loupe; odd so one sits in the centre

const windowLabel = getCurrentWebviewWindow().label;
const screenCanvas = document.querySelector<HTMLCanvasElement>('#screen')!;
const screen = screenCanvas.getContext('2d')!;
const loupe = document.querySelector<HTMLDivElement>('#loupe')!;
const loupeCanvas = document.querySelector<HTMLCanvasElement>('#loupe-canvas')!;
const loupeContext = loupeCanvas.getContext('2d')!;
const loupeInfo = document.querySelector<HTMLDivElement>('#loupe-info')!;
const hint = document.querySelector<HTMLDivElement>('#hint')!;

let frame: OverlayFrame | null = null;
let frameBitmap: ImageBitmap | null = null;
let framePixels: Uint8ClampedArray | null = null;
let loadingSessionId = 0;

let mode: Mode = { kind: 'idle' };
let selection: Selection | null = null;
/** Shared by all overlays: the one under the pointer works it out and tells the others. */
let hover: HoverTarget | null = null;
let pointer: PixelPoint | null = null;
let pointerClient = { x: 0, y: 0 };
let renderQueued = false;
/** True after S: the next capture is a scrolling capture. Shared by all overlays. */
let scrollMode = false;

// ---- Coordinates ----

function framePixelsPerCssPixel(): number {
  return frame ? frame.width / window.innerWidth : window.devicePixelRatio;
}

/** The frame pixel under a mouse event, clamped to the frame. */
function pixelAt(clientX: number, clientY: number): PixelPoint {
  const scale = framePixelsPerCssPixel();
  const width = frame?.width ?? 1;
  const height = frame?.height ?? 1;
  return {
    x: clamp(Math.floor(clientX * scale), 0, width - 1),
    y: clamp(Math.floor(clientY * scale), 0, height - 1),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function selectionBetween(a: PixelPoint, b: PixelPoint): Selection {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

function selectionSize(s: Selection) {
  return { width: s.right - s.left + 1, height: s.bottom - s.top + 1 };
}

function contains(s: Selection, p: PixelPoint): boolean {
  return p.x >= s.left && p.x <= s.right && p.y >= s.top && p.y <= s.bottom;
}

/** Handle centres in CSS pixels, for hit testing. */
function handlePositions(s: Selection): Record<Handle, { x: number; y: number }> {
  const scale = framePixelsPerCssPixel();
  const left = s.left / scale;
  const top = s.top / scale;
  const right = (s.right + 1) / scale;
  const bottom = (s.bottom + 1) / scale;
  const middleX = (left + right) / 2;
  const middleY = (top + bottom) / 2;
  return {
    nw: { x: left, y: top },
    n: { x: middleX, y: top },
    ne: { x: right, y: top },
    e: { x: right, y: middleY },
    se: { x: right, y: bottom },
    s: { x: middleX, y: bottom },
    sw: { x: left, y: bottom },
    w: { x: left, y: middleY },
  };
}

function handleAt(clientX: number, clientY: number): Handle | null {
  if (!selection) return null;
  const reach = HANDLE_SIZE;
  for (const [handle, centre] of Object.entries(handlePositions(selection)) as [Handle, { x: number; y: number }][]) {
    if (Math.abs(clientX - centre.x) <= reach && Math.abs(clientY - centre.y) <= reach) return handle;
  }
  return null;
}

// ---- Window hover ----

function rectContains(r: DesktopRect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
}

/**
 * The window under a frame pixel: the topmost one containing it. With `wantControl`,
 * the smallest control of that window under the pixel instead, if there is one.
 */
function targetAt(p: PixelPoint, wantControl: boolean): HoverTarget | null {
  if (!frame) return null;
  const x = p.x + frame.x;
  const y = p.y + frame.y;
  const index = frame.windows.findIndex((w) => rectContains(w.bounds, x, y));
  if (index < 0) return null;
  const window = frame.windows[index];
  let control: number | null = null;
  if (wantControl) {
    let smallest = Infinity;
    window.controls.forEach((rect, i) => {
      const area = rect.width * rect.height;
      if (rectContains(rect, x, y) && area < smallest) {
        smallest = area;
        control = i;
      }
    });
  }
  const bounds = control === null ? window.bounds : window.controls[control];
  return { sessionId: frame.sessionId, window: index, control, bounds };
}

function sameTarget(a: HoverTarget | null, b: HoverTarget | null): boolean {
  return a?.sessionId === b?.sessionId && a?.window === b?.window && a?.control === b?.control;
}

/** Recomputes the hovered window and tells the other overlays when it changes. */
function updateHover(ctrlHeld: boolean) {
  const next = pointer && (mode.kind === 'idle' || mode.kind === 'drawing') ? targetAt(pointer, ctrlHeld) : null;
  if (sameTarget(next, hover)) return;
  hover = next;
  emit('overlay-hover', { from: windowLabel, target: next });
  requestRender();
}

/** The hovered rectangle in this frame's pixels, as an inclusive selection. */
function hoverInFrame(target: HoverTarget): Selection {
  const left = target.bounds.x - frame!.x;
  const top = target.bounds.y - frame!.y;
  return { left, top, right: left + target.bounds.width - 1, bottom: top + target.bounds.height - 1 };
}

function hoverFitsThisMonitor(target: HoverTarget): boolean {
  const s = hoverInFrame(target);
  return s.left >= 0 && s.top >= 0 && s.right < frame!.width && s.bottom < frame!.height;
}

const HANDLE_CURSORS: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

// ---- Loading a capture session ----

async function loadSession() {
  const next = await invoke<OverlayFrame | null>('overlay_session');
  if (!next || next.sessionId === frame?.sessionId || next.sessionId === loadingSessionId) return;
  loadingSessionId = next.sessionId;

  const response = await fetch(next.frameUrl);
  if (!response.ok) return;
  const pixels = new Uint8ClampedArray(await response.arrayBuffer());
  const bitmap = await createImageBitmap(new ImageData(pixels, next.width, next.height));
  if (loadingSessionId !== next.sessionId) {
    bitmap.close(); // a newer capture started while this one was loading
    return;
  }

  frameBitmap?.close();
  frame = next;
  frameBitmap = bitmap;
  framePixels = pixels;
  mode = { kind: 'idle' };
  selection = null;
  selectionOnAnotherOverlay = false;
  hover = null;
  pointer = null;
  screenCanvas.width = next.width;
  screenCanvas.height = next.height;
  // Draw now rather than on the next animation frame: the window is still hidden, and
  // hidden pages don't get animation frames.
  render();
  await invoke('overlay_ready', { sessionId: next.sessionId });
}

/** Forgets the current frame so a stale image is never shown when the overlay reopens. */
function resetAfterCapture() {
  frame = null;
  frameBitmap?.close();
  frameBitmap = null;
  framePixels = null;
  mode = { kind: 'idle' };
  selection = null;
  selectionOnAnotherOverlay = false;
  hover = null;
  pointer = null;
  scrollMode = false;
  loupe.hidden = true;
  screen.clearRect(0, 0, screenCanvas.width, screenCanvas.height);
}

function confirmSelection() {
  if (!frame || !selection) return;
  const { width, height } = selectionSize(selection);
  if (scrollMode) {
    startScrollingCapture({ x: frame.x + selection.left, y: frame.y + selection.top, width, height });
    return;
  }
  invoke('overlay_confirm', {
    sessionId: frame.sessionId,
    selection: { x: selection.left, y: selection.top, width, height },
  });
  resetAfterCapture();
}

/** Captures the whole monitor under the pointer (`'monitor'`) or every monitor as one image. */
function captureFullScreen(which: 'monitor' | 'all') {
  if (!frame) return;
  invoke(which === 'monitor' ? 'overlay_confirm_monitor' : 'overlay_confirm_all', { sessionId: frame.sessionId });
  resetAfterCapture();
}

function captureHoveredWindow(target: HoverTarget) {
  if (!frame) return;
  if (scrollMode) {
    startScrollingCapture(target.bounds);
    return;
  }
  invoke('overlay_confirm_window', { sessionId: frame.sessionId, window: target.window, control: target.control });
  resetAfterCapture();
}

/** Hands `area` (desktop pixels) to the scrolling capture and closes the overlays. */
function startScrollingCapture(area: DesktopRect) {
  if (!frame) return;
  invoke('overlay_scroll_capture', { sessionId: frame.sessionId, area });
  resetAfterCapture();
}

/** S: start scrolling capture of the adjustable selection, or switch scroll mode on or off. */
function scrollKey() {
  if (mode.kind === 'adjusting' && selection) {
    scrollMode = true;
    confirmSelection();
  } else if (mode.kind === 'idle') {
    setScrollMode(!scrollMode);
  }
}

function setScrollMode(on: boolean) {
  scrollMode = on;
  emit('overlay-scroll-mode', { from: windowLabel, on });
  requestRender();
}

/**
 * True while another monitor's overlay holds a selection. Keys go to the focused
 * overlay, which is not always the one with the selection, so Esc needs to know.
 */
let selectionOnAnotherOverlay = false;

/** Esc and right-click: step back one level, or cancel when there is nothing to undo. */
function stepBackOrCancel(ctrlHeld: boolean) {
  if (selection || mode.kind !== 'idle') {
    stepBack(ctrlHeld);
  } else if (selectionOnAnotherOverlay) {
    emit('overlay-step-back', windowLabel);
  } else if (scrollMode) {
    setScrollMode(false);
  } else {
    cancelCapture();
  }
}

/**
 * Drops the selection (being dragged, adjusted, moved, or resized) and returns to the
 * initial choosing state on the same frozen frame, with the hover highlight back.
 */
function stepBack(ctrlHeld: boolean) {
  selection = null;
  mode = { kind: 'idle' };
  screenCanvas.style.cursor = 'crosshair';
  emit('overlay-selection-cleared', windowLabel);
  updateHover(ctrlHeld);
  requestRender();
}

function cancelCapture() {
  if (!frame) return;
  invoke('overlay_cancel', { sessionId: frame.sessionId });
  resetAfterCapture();
}

// ---- Drawing ----

function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  if (!frame || !frameBitmap) return;
  const scale = framePixelsPerCssPixel();
  screen.drawImage(frameBitmap, 0, 0);

  screen.fillStyle = DIM;
  if (selection) {
    const { width, height } = selectionSize(selection);
    // Dim everything except the selection: an outer rectangle plus the selection drawn
    // the other way round, filled with the "evenodd" rule, leaves a hole.
    screen.beginPath();
    screen.rect(0, 0, frame.width, frame.height);
    screen.rect(selection.left, selection.top, width, height);
    screen.fill('evenodd');
    drawSelectionFrame(selection, scale);
  } else if (hover && hover.sessionId === frame.sessionId) {
    const highlighted = hoverInFrame(hover);
    const { width, height } = selectionSize(highlighted);
    screen.beginPath();
    screen.rect(0, 0, frame.width, frame.height);
    screen.rect(highlighted.left, highlighted.top, width, height);
    screen.fill('evenodd');
    drawSelectionFrame(highlighted, scale, hoverLabel(hover));
    if (pointer && mode.kind === 'idle') drawCrosshair(pointer);
  } else {
    screen.fillRect(0, 0, frame.width, frame.height);
    if (pointer && mode.kind === 'idle') drawCrosshair(pointer);
  }

  updateLoupe();
  updateHint();
}

function hoverLabel(target: HoverTarget): string {
  const title = frame?.windows[target.window]?.title.trim() || 'Untitled window';
  const shortTitle = title.length > 60 ? `${title.slice(0, 57)}…` : title;
  const size = `${target.bounds.width} × ${target.bounds.height}`;
  return target.control === null ? `${shortTitle} · ${size}` : `Control in ${shortTitle} · ${size}`;
}

function drawSelectionFrame(s: Selection, scale: number, label?: string) {
  const { width, height } = selectionSize(s);
  const line = Math.max(1, Math.round(scale));
  // The border sits just outside the selection so it never covers captured pixels.
  screen.strokeStyle = ACCENT;
  screen.lineWidth = line;
  screen.strokeRect(s.left - line / 2, s.top - line / 2, width + line, height + line);

  if (mode.kind === 'adjusting' || mode.kind === 'moving' || mode.kind === 'resizing') {
    const size = HANDLE_SIZE * scale;
    screen.fillStyle = '#fff';
    screen.strokeStyle = ACCENT;
    for (const centre of Object.values(handlePositions(s))) {
      const x = centre.x * scale - size / 2;
      const y = centre.y * scale - size / 2;
      screen.fillRect(x, y, size, size);
      screen.strokeRect(x, y, size, size);
    }
  }
  drawSizeLabel(s, scale, label);
}

function drawSizeLabel(s: Selection, scale: number, label?: string) {
  const { width, height } = selectionSize(s);
  const text = label ?? `${width} × ${height}`;
  screen.font = `${12 * scale}px "Segoe UI", sans-serif`;
  const padding = 5 * scale;
  const boxWidth = screen.measureText(text).width + padding * 2;
  const boxHeight = 20 * scale;
  const gap = 6 * scale;
  // Above the selection if there is room, otherwise just inside its top edge (and
  // never off this monitor, for a window that starts on another one).
  let y = s.top - boxHeight - gap;
  if (y < 0) y = Math.max(s.top, 0) + gap;
  const x = clamp(s.left, 0, frame!.width - boxWidth);
  screen.fillStyle = 'rgba(20, 22, 26, 0.85)';
  screen.fillRect(x, y, boxWidth, boxHeight);
  screen.fillStyle = '#fff';
  screen.textBaseline = 'middle';
  screen.fillText(text, x + padding, y + boxHeight / 2);
}

function drawCrosshair(p: PixelPoint) {
  screen.fillStyle = 'rgba(255, 255, 255, 0.55)';
  screen.fillRect(0, p.y, frame!.width, 1);
  screen.fillRect(p.x, 0, 1, frame!.height);
}

/** The magnifier next to the pointer, with the pixel position and colour under it. */
function updateLoupe() {
  const showLoupe =
    pointer !== null && (mode.kind === 'idle' || mode.kind === 'drawing' || mode.kind === 'resizing');
  loupe.hidden = !showLoupe;
  if (!showLoupe || !pointer || !frameBitmap || !frame) return;

  const devicePixels = Math.round(LOUPE_CSS_SIZE * window.devicePixelRatio);
  if (loupeCanvas.width !== devicePixels) {
    loupeCanvas.width = devicePixels;
    loupeCanvas.height = devicePixels;
  }
  const cell = devicePixels / LOUPE_PIXELS;
  const half = Math.floor(LOUPE_PIXELS / 2);
  loupeContext.imageSmoothingEnabled = false;
  loupeContext.fillStyle = '#000';
  loupeContext.fillRect(0, 0, devicePixels, devicePixels);
  // Copy the pixels around the pointer cell by cell, so pixels past the edge of the
  // screen stay black instead of stretching the edge.
  const first = { x: pointer.x - half, y: pointer.y - half };
  const sourceLeft = Math.max(first.x, 0);
  const sourceTop = Math.max(first.y, 0);
  const sourceRight = Math.min(first.x + LOUPE_PIXELS, frame.width);
  const sourceBottom = Math.min(first.y + LOUPE_PIXELS, frame.height);
  loupeContext.drawImage(
    frameBitmap,
    sourceLeft,
    sourceTop,
    sourceRight - sourceLeft,
    sourceBottom - sourceTop,
    (sourceLeft - first.x) * cell,
    (sourceTop - first.y) * cell,
    (sourceRight - sourceLeft) * cell,
    (sourceBottom - sourceTop) * cell,
  );

  loupeContext.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  loupeContext.lineWidth = 1;
  loupeContext.beginPath();
  for (let i = 1; i < LOUPE_PIXELS; i++) {
    const at = Math.round(i * cell) + 0.5;
    loupeContext.moveTo(at, 0);
    loupeContext.lineTo(at, devicePixels);
    loupeContext.moveTo(0, at);
    loupeContext.lineTo(devicePixels, at);
  }
  loupeContext.stroke();
  loupeContext.strokeStyle = ACCENT;
  loupeContext.lineWidth = 2;
  loupeContext.strokeRect(half * cell, half * cell, cell, cell);

  loupeInfo.textContent = `${pointer.x}, ${pointer.y}   ${colourAt(pointer)}`;

  // Keep the loupe beside the pointer, flipping to the other side near screen edges.
  const offset = 20;
  const box = loupe.getBoundingClientRect();
  let left = pointerClient.x + offset;
  let top = pointerClient.y + offset;
  if (left + box.width > window.innerWidth) left = pointerClient.x - offset - box.width;
  if (top + box.height > window.innerHeight) top = pointerClient.y - offset - box.height;
  loupe.style.transform = `translate(${left}px, ${top}px)`;
}

function colourAt(p: PixelPoint): string {
  if (!framePixels || !frame) return '';
  const offset = (p.y * frame.width + p.x) * 4;
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(framePixels[offset])}${hex(framePixels[offset + 1])}${hex(framePixels[offset + 2])}`.toUpperCase();
}

function updateHint() {
  hint.textContent =
    mode.kind === 'idle'
      ? scrollMode
        ? 'Scrolling capture: click the window or drag over the area to scroll · Esc to go back'
        : 'Click a window to capture it (hold Ctrl for a control) · Drag to select an area · Shift to adjust · S scrolling capture · F full screen · A all monitors · Esc to cancel'
      : mode.kind === 'drawing'
        ? ''
        : 'Drag the edges to adjust · Enter to capture · S scrolling capture · Esc to select again';
  // Step out of the way when the pointer comes near the hint.
  hint.classList.toggle('at-bottom', pointerClient.y < 80);
}

// ---- Input ----

screenCanvas.addEventListener('pointerdown', (event) => {
  if (!frame) return;
  if (event.button === 2) {
    // Right-click steps back like Esc: drops the current selection, or cancels when
    // there is none.
    stepBackOrCancel(event.ctrlKey);
    return;
  }
  if (event.button !== 0) return;
  // Pointer capture keeps the moves coming even if the mouse leaves this window.
  screenCanvas.setPointerCapture(event.pointerId);
  const at = pixelAt(event.clientX, event.clientY);

  if (mode.kind === 'adjusting' && selection) {
    const handle = handleAt(event.clientX, event.clientY);
    if (handle) {
      const edgeX = handle.includes('w') ? selection.left : selection.right;
      const edgeY = handle.includes('n') ? selection.top : selection.bottom;
      mode = { kind: 'resizing', handle, grabOffset: { x: edgeX - at.x, y: edgeY - at.y } };
      return;
    }
    if (contains(selection, at)) {
      mode = { kind: 'moving', start: at, original: { ...selection } };
      return;
    }
  }

  // Starting a new selection here clears any selection on the other monitors.
  emit('overlay-selection-started', windowLabel);
  selection = null;
  mode = { kind: 'drawing', anchor: at, startClientX: event.clientX, startClientY: event.clientY, moved: false };
  requestRender();
});

screenCanvas.addEventListener('pointermove', (event) => {
  if (!frame) return;
  pointerClient = { x: event.clientX, y: event.clientY };
  pointer = pixelAt(event.clientX, event.clientY);

  switch (mode.kind) {
    case 'idle':
      updateHover(event.ctrlKey);
      break;
    case 'drawing': {
      const distance = Math.hypot(event.clientX - mode.startClientX, event.clientY - mode.startClientY);
      if (distance >= DRAG_THRESHOLD && !mode.moved) {
        mode.moved = true;
        hover = null; // a drag means a region, not the window under the pointer
        emit('overlay-hover', { from: windowLabel, target: null });
      }
      if (mode.moved) selection = selectionBetween(mode.anchor, pointer);
      break;
    }
    case 'moving': {
      const { width, height } = selectionSize(mode.original);
      const left = clamp(mode.original.left + pointer.x - mode.start.x, 0, frame.width - width);
      const top = clamp(mode.original.top + pointer.y - mode.start.y, 0, frame.height - height);
      selection = { left, top, right: left + width - 1, bottom: top + height - 1 };
      break;
    }
    case 'resizing':
      if (selection) {
        const target = { x: pointer.x + mode.grabOffset.x, y: pointer.y + mode.grabOffset.y };
        selection = resized(selection, mode.handle, target, frame);
      }
      break;
    case 'adjusting': {
      const handle = handleAt(event.clientX, event.clientY);
      screenCanvas.style.cursor = handle
        ? HANDLE_CURSORS[handle]
        : selection && contains(selection, pointer)
          ? 'move'
          : 'crosshair';
      break;
    }
  }
  requestRender();
});

/** Moves the edges named by `handle` to `p`, keeping the selection on screen and at least 1×1. */
function resized(s: Selection, handle: Handle, p: PixelPoint, bounds: OverlayFrame): Selection {
  const x = clamp(p.x, 0, bounds.width - 1);
  const y = clamp(p.y, 0, bounds.height - 1);
  const next = { ...s };
  if (handle.includes('w')) next.left = Math.min(x, s.right);
  if (handle.includes('e')) next.right = Math.max(x, s.left);
  if (handle.includes('n')) next.top = Math.min(y, s.bottom);
  if (handle.includes('s')) next.bottom = Math.max(y, s.top);
  return next;
}

screenCanvas.addEventListener('pointerup', (event) => {
  if (event.button !== 0) return;
  switch (mode.kind) {
    case 'drawing':
      if (!mode.moved || !selection) {
        // A click captures the highlighted window. Shift-click makes it an adjustable
        // selection instead, when the window lies on this monitor.
        const target = hover;
        selection = null;
        mode = { kind: 'idle' };
        if (target && event.shiftKey && hoverFitsThisMonitor(target)) {
          selection = hoverInFrame(target);
          hover = null;
          mode = { kind: 'adjusting' };
        } else if (target) {
          captureHoveredWindow(target);
          return;
        } else {
          // A click on nothing: no selection came of it, so tell the other overlays.
          emit('overlay-selection-cleared', windowLabel);
        }
      } else if (event.shiftKey) {
        mode = { kind: 'adjusting' };
      } else {
        confirmSelection();
        return;
      }
      break;
    case 'moving':
    case 'resizing':
      mode = { kind: 'adjusting' };
      break;
  }
  requestRender();
});

screenCanvas.addEventListener('dblclick', (event) => {
  if (mode.kind === 'adjusting' && selection && contains(selection, pixelAt(event.clientX, event.clientY))) {
    confirmSelection();
  }
});

screenCanvas.addEventListener('pointerleave', () => {
  if (mode.kind === 'idle' || mode.kind === 'adjusting') {
    pointer = null;
    requestRender();
  }
});

window.addEventListener('contextmenu', (event) => event.preventDefault());

// Pressing or releasing Ctrl switches between the window and the control under the
// pointer. Keys reach the focused overlay, which may not be the one under the pointer,
// so the change is broadcast and the overlay that has the pointer reacts.
window.addEventListener('keyup', (event) => {
  if (event.key === 'Control') emit('overlay-ctrl', false);
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Control' && !event.repeat) emit('overlay-ctrl', true);
  const plainKey = !event.ctrlKey && !event.altKey && !event.metaKey;
  if (event.key === 'Escape') {
    stepBackOrCancel(event.ctrlKey);
  } else if (plainKey && event.key.toLowerCase() === 'f' && mode.kind !== 'drawing') {
    captureFullScreen('monitor');
  } else if (plainKey && event.key.toLowerCase() === 'a' && mode.kind !== 'drawing') {
    captureFullScreen('all');
  } else if (plainKey && event.key.toLowerCase() === 's' && mode.kind !== 'drawing') {
    scrollKey();
  } else if (event.key === 'Enter' && selection && mode.kind === 'adjusting') {
    event.preventDefault();
    confirmSelection();
  }
});

await listen<string>('overlay-selection-started', (event) => {
  if (event.payload === windowLabel) return;
  selectionOnAnotherOverlay = true;
  if (selection) {
    selection = null;
    mode = { kind: 'idle' };
    requestRender();
  }
});
await listen<string>('overlay-selection-cleared', (event) => {
  if (event.payload !== windowLabel) selectionOnAnotherOverlay = false;
});
// Esc pressed on another overlay while the selection lives on this one.
await listen<string>('overlay-step-back', (event) => {
  if (event.payload !== windowLabel && (selection || mode.kind !== 'idle')) stepBack(false);
});
await listen<{ from: string; target: HoverTarget | null }>('overlay-hover', (event) => {
  if (event.payload.from === windowLabel) return;
  hover = event.payload.target;
  requestRender();
});
await listen<boolean>('overlay-ctrl', (event) => {
  if (pointer && mode.kind === 'idle') updateHover(event.payload);
});
await listen<{ from: string; on: boolean }>('overlay-scroll-mode', (event) => {
  if (event.payload.from === windowLabel) return;
  scrollMode = event.payload.on;
  requestRender();
});
await listen('overlay-session', () => loadSession());
await loadSession();
