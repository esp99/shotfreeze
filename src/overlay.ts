// Capture overlay: one of these pages covers each monitor during a capture.
//
// The page shows the monitor's frozen frame and lets the user drag out a region.
// Everything is tracked in physical desktop pixels, which all monitors share (see
// `overlay/selection.ts`). The window is exactly as large as the monitor, so one frame
// pixel is one device pixel on screen, whatever the display scaling. Mouse positions
// arrive in CSS pixels and are converted with `desktopPixelAt`.
//
// A selection can cover several monitors. The overlay where the mouse button went down
// keeps receiving the mouse until it is released, also over other monitors, so that one
// overlay runs the drag. It sends the selection to the others (`shareSelection`), which
// draw their part of it. While nothing is being dragged, every overlay can act on an
// adjustable selection: take it over by a handle, confirm it, or drop it.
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
// Scrolling capture works on one monitor: in this mode a selection stops at the monitor's
// edge, and a selection or window covering several is cut to the one holding most of it.
//
// The capture bar at the top of every monitor changes what is captured (`choice`): a
// screenshot or a video, and an area, a window, or a scrolling capture. Its Full screen and
// All monitors act at once, like F and A, and V switches between screenshot and video. The
// overlays share the choice (`setChoice`). A delay closes the overlays and opens them again
// on a newly frozen screen, with the same choice.
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
  choiceFromStart,
  monitorWithMostOf,
  needsOneMonitor,
  startFromChoice,
  withoutScrolling,
  withPick,
  withVideo,
  type BarAction,
  type CaptureChoice,
  type OverlayStart,
  type RecordedSound,
} from './overlay/bar.ts';
import { barReach, closeDelayMenu, hideBar, installBar, isDelayMenuOpen, showBar } from './overlay/bar-view.ts';
import { hintText } from './overlay/hint.ts';
import {
  clamp,
  clampToRect,
  clipSelection,
  desktopPixelAt,
  handleAt,
  handlePositions,
  moved,
  rectContains,
  rectFromSelection,
  resized,
  selectionBetween,
  selectionContains,
  selectionFromRect,
  type DesktopPoint,
  type DesktopRect,
  type Handle,
  type Selection,
} from './overlay/selection.ts';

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
  /** The smallest rectangle around all monitors. Selections stay inside it. */
  desktop: DesktopRect;
  /** Every monitor in desktop pixels. */
  monitors: DesktopRect[];
  frameUrl: string;
  /** Every window on screen when the capture started, topmost first. */
  windows: ScreenWindow[];
  /** What the bar starts with; `any` for the hotkey. */
  start: OverlayStart;
  /** Whether videos are recorded with the computer's sound, and with the microphone. */
  recordSound: boolean;
  recordMicrophone: boolean;
}

/** What the overlay whose bar or keys change the choice tells the others. */
interface SharedChoice {
  from: string;
  sessionId: number;
  choice: CaptureChoice;
  sound: RecordedSound;
}

/** The window (or control inside it) that a click would capture. */
interface HoverTarget {
  sessionId: number;
  window: number;
  control: number | null;
  bounds: DesktopRect;
}

type Mode =
  | { kind: 'idle' }
  | { kind: 'drawing'; anchor: DesktopPoint; startClientX: number; startClientY: number; moved: boolean }
  | { kind: 'adjusting' }
  | { kind: 'moving'; start: DesktopPoint; original: Selection }
  // `grabOffset` is the distance from the pointer to the edges being dragged, so the
  // edge doesn't jump by a pixel when the handle is grabbed slightly off-centre.
  | { kind: 'resizing'; handle: Handle; grabOffset: DesktopPoint }
  // Another overlay has the mouse: it is drawing, moving, or resizing the selection.
  | { kind: 'watching' };

/** What the overlay that changes the selection tells the others. */
interface SharedSelection {
  from: string;
  sessionId: number;
  /** Counts up with every change. Messages can overtake each other; older ones are dropped. */
  revision: number;
  selection: Selection | null;
  /** True while a drag is going on in the sending overlay. */
  dragging: boolean;
  /** The pointer while an edge follows it, so the overlay under it can show the loupe. */
  pointer: DesktopPoint | null;
}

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
/** The same on every overlay, in desktop pixels. It can lie partly or wholly on other monitors. */
let selection: Selection | null = null;
let selectionRevision = 0;
/** Shared by all overlays: the one under the pointer works it out and tells the others. */
let hover: HoverTarget | null = null;
/** In desktop pixels. During a drag it can be on another monitor. */
let pointer: DesktopPoint | null = null;
let pointerClient = { x: 0, y: 0 };
let renderQueued = false;
/** What the next click or drag captures. Shared by all overlays. */
let choice: CaptureChoice = choiceFromStart('any');
let recordedSound: RecordedSound = { computer: false, microphone: false };

// ---- Coordinates ----

function framePixelsPerCssPixel(): number {
  return frame ? frame.width / window.innerWidth : window.devicePixelRatio;
}

/** This overlay's monitor in desktop pixels. */
function monitorRect(): DesktopRect {
  return { x: frame!.x, y: frame!.y, width: frame!.width, height: frame!.height };
}

/** The desktop pixel under a mouse event; on another monitor when a drag has left this one. */
function pixelAt(event: MouseEvent): DesktopPoint {
  return clampToRect(
    desktopPixelAt(event.clientX, event.clientY, monitorRect(), framePixelsPerCssPixel()),
    frame!.desktop,
  );
}

/** Remembers where the pointer is, in desktop pixels and (for the loupe) in this page. */
function setPointer(next: DesktopPoint | null) {
  pointer = next;
  if (!next || !frame) return;
  const scale = framePixelsPerCssPixel();
  pointerClient = { x: (next.x - frame.x) / scale, y: (next.y - frame.y) / scale };
}

function pointerIsOnThisMonitor(): boolean {
  return pointer !== null && frame !== null && rectContains(monitorRect(), pointer);
}

function isDragging(): boolean {
  return mode.kind === 'drawing' || mode.kind === 'moving' || mode.kind === 'resizing';
}

function handleUnder(at: DesktopPoint): Handle | null {
  return selection && handleAt(selection, at, HANDLE_SIZE * framePixelsPerCssPixel());
}

// ---- Sharing the selection between overlays ----

/** Tells the other overlays about the selection and whether this one is dragging it. */
function shareSelection() {
  if (!frame) return;
  selectionRevision += 1;
  const message: SharedSelection = {
    from: windowLabel,
    sessionId: frame.sessionId,
    revision: selectionRevision,
    selection,
    dragging: isDragging(),
    pointer: mode.kind === 'drawing' || mode.kind === 'resizing' ? pointer : null,
  };
  emit('overlay-selection', message);
}

function receiveSelection(message: SharedSelection) {
  if (message.from === windowLabel || message.sessionId !== frame?.sessionId) return;
  if (message.revision <= selectionRevision) return;
  selectionRevision = message.revision;
  selection = message.selection;
  mode = { kind: message.dragging ? 'watching' : selection ? 'adjusting' : 'idle' };
  if (selection) hover = null;
  setPointer(message.pointer && rectContains(monitorRect(), message.pointer) ? message.pointer : null);
  screenCanvas.style.cursor = 'crosshair';
  requestRender();
}

// ---- Window hover ----

/**
 * The window under a desktop pixel: the topmost one containing it. With `wantControl`,
 * the smallest control of that window under the pixel instead, if there is one.
 */
function targetAt(p: DesktopPoint, wantControl: boolean): HoverTarget | null {
  if (!frame) return null;
  const index = frame.windows.findIndex((w) => rectContains(w.bounds, p));
  if (index < 0) return null;
  const window = frame.windows[index];
  let control: number | null = null;
  if (wantControl) {
    let smallest = Infinity;
    window.controls.forEach((rect, i) => {
      const area = rect.width * rect.height;
      if (rectContains(rect, p) && area < smallest) {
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
  selectionRevision = 0;
  hover = null;
  pointer = null;
  // Until the mouse moves here, the hint stays at the top.
  pointerClient = { x: 0, y: Infinity };
  // Also clears what was chosen during the previous capture.
  choice = choiceFromStart(next.start);
  recordedSound = { computer: next.recordSound, microphone: next.recordMicrophone };
  screenCanvas.style.cursor = 'crosshair';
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
  hover = null;
  pointer = null;
  choice = choiceFromStart('any');
  loupe.hidden = true;
  hideBar();
  screen.clearRect(0, 0, screenCanvas.width, screenCanvas.height);
}

function confirmSelection() {
  if (!frame || !selection) return;
  const area = rectFromSelection(selection);
  if (choice.pick === 'scrolling') {
    startScrollingCapture(area);
    return;
  }
  if (choice.video) {
    startRecording(area);
    return;
  }
  invoke('overlay_confirm', { sessionId: frame.sessionId, area });
  resetAfterCapture();
}

/** Captures the whole monitor under the pointer (`'monitor'`) or every monitor as one image. */
function captureFullScreen(which: 'monitor' | 'all') {
  if (!frame) return;
  if (choice.video) {
    // A video shows one monitor.
    if (which === 'monitor') startRecording(null);
    return;
  }
  invoke(which === 'monitor' ? 'overlay_confirm_monitor' : 'overlay_confirm_all', { sessionId: frame.sessionId });
  resetAfterCapture();
}

function captureHoveredWindow(target: HoverTarget) {
  if (!frame) return;
  if (choice.pick === 'scrolling') {
    startScrollingCapture(target.bounds);
    return;
  }
  if (choice.video) {
    startRecording(target.bounds, target.window);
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

/** Hands `area`, or the monitor under the pointer without one, to the video recording. */
function startRecording(area: DesktopRect | null, picked: number | null = null) {
  if (!frame) return;
  invoke('overlay_record', { sessionId: frame.sessionId, area, picked });
  resetAfterCapture();
}

/** S: start scrolling capture of the adjustable selection, or switch scroll mode on or off. */
function scrollKey() {
  if (choice.video) return;
  if (mode.kind === 'adjusting' && selection) {
    choice = withPick(choice, 'scrolling');
    confirmSelection();
  } else if (mode.kind === 'idle') {
    setChoice(choice.pick === 'scrolling' ? withoutScrolling(choice) : withPick(choice, 'scrolling'));
  }
}

/** Where a selection may reach: every monitor, or only this one. */
function selectionBounds(): DesktopRect {
  return needsOneMonitor(choice) ? monitorRect() : frame!.desktop;
}

/**
 * Changes what is captured, here and on the other overlays. An adjustable selection stays
 * where the new choice can use it: Window needs a click on a window instead, and a video or
 * a scrolling capture gets the part on the monitor holding most of it.
 */
function setChoice(next: CaptureChoice, sound = recordedSound) {
  if (!frame) return;
  choice = next;
  recordedSound = sound;
  const message: SharedChoice = { from: windowLabel, sessionId: frame.sessionId, choice, sound };
  emit('overlay-choice', message);
  if (mode.kind === 'adjusting' && selection) {
    if (choice.pick === 'window') {
      stepBack(false);
    } else if (needsOneMonitor(choice)) {
      const monitor = monitorWithMostOf(frame.monitors, rectFromSelection(selection));
      const clipped = monitor && clipSelection(selection, monitor);
      if (clipped) {
        selection = clipped;
        shareSelection();
      }
    }
  }
  requestRender();
}

function switchSound(source: keyof RecordedSound) {
  const on = !recordedSound[source];
  setChoice(choice, { ...recordedSound, [source]: on });
  invoke('set_record_sound', { source, on }).catch(console.error);
}

/** A click on the capture bar. */
function barAction(action: Exclude<BarAction, 'delay'>) {
  if (!frame) return;
  switch (action) {
    case 'screenshot':
    case 'video':
      setChoice(withVideo(choice, action === 'video'));
      break;
    case 'any':
    case 'window':
    case 'scrolling':
      setChoice(withPick(choice, action));
      break;
    case 'monitor':
      captureFullScreen('monitor');
      break;
    case 'allMonitors':
      captureFullScreen('all');
      break;
    case 'sound':
      switchSound('computer');
      break;
    case 'microphone':
      switchSound('microphone');
      break;
    case 'close':
      cancelCapture();
      break;
  }
}

/** Closes the overlays; Rust counts down and opens them again with the same choice. */
function delayCapture(seconds: number) {
  if (!frame) return;
  invoke('overlay_delay', { sessionId: frame.sessionId, start: startFromChoice(choice), seconds });
  resetAfterCapture();
}

/** Esc and right-click: step back one level, or cancel when there is nothing to undo. */
function stepBackOrCancel(ctrlHeld: boolean) {
  if (isDelayMenuOpen()) {
    closeDelayMenu();
  } else if (mode.kind === 'watching') {
    // Keys go to the focused overlay, which is not always the one being dragged on.
    // The overlay with the drag has to end it, or its next mouse move would go on.
    emit('overlay-step-back', windowLabel);
  } else if (mode.kind !== 'idle') {
    stepBack(ctrlHeld);
  } else if (choice.beforeScrolling) {
    setChoice(withoutScrolling(choice));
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
  shareSelection();
  updateHover(ctrlHeld);
  if (!pointerIsOnThisMonitor()) setPointer(null);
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
  // Shift the drawing so desktop coordinates can be used as they are: this monitor's
  // top-left pixel lands on the canvas's 0,0. Whole pixels, so nothing is blurred.
  screen.setTransform(1, 0, 0, 1, -frame.x, -frame.y);
  screen.drawImage(frameBitmap, frame.x, frame.y);

  screen.fillStyle = DIM;
  const highlighted =
    selection ?? (hover && hover.sessionId === frame.sessionId ? selectionFromRect(hover.bounds) : null);
  // Dim everything except the highlighted part: the monitor plus the highlight as a
  // second rectangle, filled with the "evenodd" rule, leaves a hole.
  screen.beginPath();
  screen.rect(frame.x, frame.y, frame.width, frame.height);
  if (highlighted) {
    const { x, y, width, height } = rectFromSelection(highlighted);
    screen.rect(x, y, width, height);
  }
  // A highlight reaching onto other monitors sticks out of this one's rectangle. The
  // canvas cuts that off.
  screen.fill('evenodd');
  if (highlighted) drawSelectionFrame(highlighted, scale, selection ? undefined : hoverLabel(hover!));
  if (!selection && mode.kind === 'idle' && pointer && pointerIsOnThisMonitor()) drawCrosshair(pointer);

  updateLoupe();
  updateBar();
  updateHint();
}

function hoverLabel(target: HoverTarget): string {
  const title = frame?.windows[target.window]?.title.trim() || 'Untitled window';
  const shortTitle = title.length > 60 ? `${title.slice(0, 57)}…` : title;
  const size = `${target.bounds.width} × ${target.bounds.height}`;
  return target.control === null ? `${shortTitle} · ${size}` : `Control in ${shortTitle} · ${size}`;
}

function drawSelectionFrame(s: Selection, scale: number, label?: string) {
  const { width, height } = rectFromSelection(s);
  const line = Math.max(1, Math.round(scale));
  // The border sits just outside the selection so it never covers captured pixels.
  screen.strokeStyle = ACCENT;
  screen.lineWidth = line;
  screen.strokeRect(s.left - line / 2, s.top - line / 2, width + line, height + line);

  if (selection && (mode.kind === 'adjusting' || mode.kind === 'moving' || mode.kind === 'resizing')) {
    const size = HANDLE_SIZE * scale;
    screen.fillStyle = '#fff';
    screen.strokeStyle = ACCENT;
    for (const centre of Object.values(handlePositions(s))) {
      const x = centre.x - size / 2;
      const y = centre.y - size / 2;
      screen.fillRect(x, y, size, size);
      screen.strokeRect(x, y, size, size);
    }
  }
  drawSizeLabel(s, scale, label);
}

function drawSizeLabel(s: Selection, scale: number, label?: string) {
  // Each monitor labels the part it shows; a monitor showing none of it stays clean.
  const visible = clipSelection(s, monitorRect());
  if (!visible) return;
  const { width, height } = rectFromSelection(s);
  const text = label ?? `${width} × ${height}`;
  screen.font = `${12 * scale}px "Segoe UI", sans-serif`;
  const padding = 5 * scale;
  const boxWidth = screen.measureText(text).width + padding * 2;
  const boxHeight = 20 * scale;
  const gap = 6 * scale;
  // Above the selection if there is room, otherwise just inside its top edge (and
  // never off this monitor, for a selection that starts on another one).
  let y = s.top - boxHeight - gap;
  if (y < frame!.y) y = visible.top + gap;
  const x = clamp(s.left, frame!.x, frame!.x + frame!.width - boxWidth);
  screen.fillStyle = 'rgba(20, 22, 26, 0.85)';
  screen.fillRect(x, y, boxWidth, boxHeight);
  screen.fillStyle = '#fff';
  screen.textBaseline = 'middle';
  screen.fillText(text, x + padding, y + boxHeight / 2);
}

function drawCrosshair(p: DesktopPoint) {
  screen.fillStyle = 'rgba(255, 255, 255, 0.55)';
  screen.fillRect(frame!.x, p.y, frame!.width, 1);
  screen.fillRect(p.x, frame!.y, 1, frame!.height);
}

/**
 * The magnifier next to the pointer, with the pixel position and colour under it. During
 * a drag the overlay under the pointer shows it, which can be another one than the
 * overlay that runs the drag.
 */
function updateLoupe() {
  const showLoupe = pointerIsOnThisMonitor() && mode.kind !== 'adjusting' && mode.kind !== 'moving';
  loupe.hidden = !showLoupe;
  if (!showLoupe || !pointer || !frameBitmap || !frame) return;
  // Position inside this monitor's frame.
  const at = { x: pointer.x - frame.x, y: pointer.y - frame.y };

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
  const first = { x: at.x - half, y: at.y - half };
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
    const line = Math.round(i * cell) + 0.5;
    loupeContext.moveTo(line, 0);
    loupeContext.lineTo(line, devicePixels);
    loupeContext.moveTo(0, line);
    loupeContext.lineTo(devicePixels, line);
  }
  loupeContext.stroke();
  loupeContext.strokeStyle = ACCENT;
  loupeContext.lineWidth = 2;
  loupeContext.strokeRect(half * cell, half * cell, cell, cell);

  loupeInfo.textContent = `${at.x}, ${at.y}   ${colourAt(at)}`;

  // Keep the loupe beside the pointer, flipping to the other side near screen edges.
  const offset = 20;
  const box = loupe.getBoundingClientRect();
  let left = pointerClient.x + offset;
  let top = pointerClient.y + offset;
  if (left + box.width > window.innerWidth) left = pointerClient.x - offset - box.width;
  if (top + box.height > window.innerHeight) top = pointerClient.y - offset - box.height;
  loupe.style.transform = `translate(${left}px, ${top}px)`;
}

/** The colour of a pixel of this monitor's frame. */
function colourAt(p: DesktopPoint): string {
  if (!framePixels || !frame) return '';
  const offset = (p.y * frame.width + p.x) * 4;
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(framePixels[offset])}${hex(framePixels[offset + 1])}${hex(framePixels[offset + 2])}`.toUpperCase();
}

/** Shows the bar except during a drag. It moves to the bottom when it would cover a selection. */
function updateBar() {
  if (!frame || mode.kind === 'watching' || mode.kind === 'moving' || mode.kind === 'resizing') return hideBar();
  if (mode.kind === 'drawing') {
    if (mode.moved) hideBar();
    return;
  }
  let atBottom = false;
  if (selection) {
    const reach = barReach() * framePixelsPerCssPixel();
    const { x, y, width, height } = monitorRect();
    const covered = (top: number) => clipSelection(selection!, { x, y: top, width, height: reach }) !== null;
    atBottom = covered(y) && !covered(y + height - reach);
  }
  showBar(choice, recordedSound, atBottom);
}

function updateHint() {
  const step =
    mode.kind === 'idle' ? 'choosing' : mode.kind === 'drawing' || mode.kind === 'watching' ? 'dragging' : 'adjusting';
  hint.textContent = hintText({ step, choice });
  // Step out of the way when the pointer comes near the hint.
  hint.classList.toggle('at-bottom', pointerClient.y < 120);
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
  if (event.button !== 0 || mode.kind === 'watching') return;
  if (isDelayMenuOpen()) {
    closeDelayMenu();
    return;
  }
  // Pointer capture keeps the moves coming when the mouse leaves this window, so a drag
  // can go on over another monitor.
  screenCanvas.setPointerCapture(event.pointerId);
  const at = pixelAt(event);
  setPointer(at);

  if (mode.kind === 'adjusting' && selection) {
    const handle = handleUnder(at);
    if (handle) {
      const edgeX = handle.includes('w') ? selection.left : selection.right;
      const edgeY = handle.includes('n') ? selection.top : selection.bottom;
      mode = { kind: 'resizing', handle, grabOffset: { x: edgeX - at.x, y: edgeY - at.y } };
      shareSelection();
      return;
    }
    if (selectionContains(selection, at)) {
      mode = { kind: 'moving', start: at, original: { ...selection } };
      shareSelection();
      return;
    }
  }

  selection = null;
  mode = { kind: 'drawing', anchor: at, startClientX: event.clientX, startClientY: event.clientY, moved: false };
  shareSelection();
  requestRender();
});

screenCanvas.addEventListener('pointermove', (event) => {
  // While another overlay runs a drag, it also says where the pointer is.
  if (!frame || mode.kind === 'watching') return;
  const at = pixelAt(event);
  setPointer(at);

  switch (mode.kind) {
    case 'idle':
      updateHover(event.ctrlKey);
      break;
    case 'drawing': {
      const distance = Math.hypot(event.clientX - mode.startClientX, event.clientY - mode.startClientY);
      if (distance >= DRAG_THRESHOLD && !mode.moved && choice.pick !== 'window') {
        mode.moved = true;
        hover = null; // a drag means a region, not the window under the pointer
        emit('overlay-hover', { from: windowLabel, target: null });
      }
      if (mode.moved) selection = selectionBetween(mode.anchor, needsOneMonitor(choice) ? clampToRect(at, monitorRect()) : at);
      break;
    }
    case 'moving':
      selection = moved(mode.original, at.x - mode.start.x, at.y - mode.start.y, selectionBounds());
      break;
    case 'resizing':
      if (selection) {
        const target = { x: at.x + mode.grabOffset.x, y: at.y + mode.grabOffset.y };
        selection = resized(selection, mode.handle, target, selectionBounds());
      }
      break;
    case 'adjusting': {
      const handle = handleUnder(at);
      screenCanvas.style.cursor = handle
        ? HANDLE_CURSORS[handle]
        : selection && selectionContains(selection, at)
          ? 'move'
          : 'crosshair';
      break;
    }
  }
  if (isDragging()) shareSelection();
  requestRender();
});

screenCanvas.addEventListener('pointerup', (event) => {
  if (event.button !== 0 || !isDragging()) return;
  switch (mode.kind) {
    case 'drawing':
      if (!mode.moved || !selection) {
        // A click captures the highlighted window. Shift-click makes the part of it that
        // is on the desktop an adjustable selection instead.
        const target = hover;
        selection = target && event.shiftKey ? clipSelection(selectionFromRect(target.bounds), selectionBounds()) : null;
        if (selection) {
          hover = null;
          mode = { kind: 'adjusting' };
        } else {
          mode = { kind: 'idle' };
          if (target) {
            captureHoveredWindow(target);
            return;
          }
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
  shareSelection();
  // The other overlays take over the pointer when the drag ended on their monitor.
  if (!pointerIsOnThisMonitor()) setPointer(null);
  requestRender();
});

screenCanvas.addEventListener('dblclick', (event) => {
  if (mode.kind === 'adjusting' && selection && selectionContains(selection, pixelAt(event))) {
    confirmSelection();
  }
});

screenCanvas.addEventListener('pointerleave', () => {
  if (mode.kind === 'idle' || mode.kind === 'adjusting') {
    setPointer(null);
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
  // F, A, and S wait until a new selection has been drawn, here or on another overlay.
  const plainKey =
    !event.ctrlKey && !event.altKey && !event.metaKey && mode.kind !== 'drawing' && mode.kind !== 'watching';
  if (event.key === 'Escape') {
    stepBackOrCancel(event.ctrlKey);
  } else if (plainKey && event.key.toLowerCase() === 'f') {
    captureFullScreen('monitor');
  } else if (plainKey && event.key.toLowerCase() === 'a') {
    captureFullScreen('all');
  } else if (plainKey && event.key.toLowerCase() === 's') {
    scrollKey();
  } else if (plainKey && event.key.toLowerCase() === 'v') {
    if (mode.kind === 'idle' || mode.kind === 'adjusting') setChoice(withVideo(choice, !choice.video));
  } else if (event.target instanceof HTMLButtonElement) {
    // Enter presses the button of the bar that Tab reached.
  } else if (event.key === 'Enter' && selection && mode.kind === 'adjusting') {
    event.preventDefault();
    confirmSelection();
  }
});

await listen<SharedSelection>('overlay-selection', (event) => receiveSelection(event.payload));
// Esc pressed on another overlay while the selection lives on this one.
await listen<string>('overlay-step-back', (event) => {
  if (event.payload !== windowLabel && isDragging()) stepBack(false);
});
await listen<{ from: string; target: HoverTarget | null }>('overlay-hover', (event) => {
  if (event.payload.from === windowLabel) return;
  hover = event.payload.target;
  requestRender();
});
await listen<boolean>('overlay-ctrl', (event) => {
  if (pointer && mode.kind === 'idle') updateHover(event.payload);
});
await listen<SharedChoice>('overlay-choice', (event) => {
  if (event.payload.from === windowLabel || event.payload.sessionId !== frame?.sessionId) return;
  choice = event.payload.choice;
  recordedSound = event.payload.sound;
  requestRender();
});
installBar({
  act: barAction,
  delay: delayCapture,
  // Nothing is highlighted or magnified while the pointer is on the bar.
  pointerEntered: () => {
    if (mode.kind !== 'idle') return;
    setPointer(null);
    updateHover(false);
    requestRender();
  },
});
await listen('overlay-session', () => loadSession());
await loadSession();
