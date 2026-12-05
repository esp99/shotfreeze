// Editor window for one capture (editor.html?id=<capture id>).
//
// The untouched original is drawn on a canvas with the capture's annotations on top.
// Annotations are objects (see src/editor/model.ts) kept in image-pixel coordinates, so
// zooming, panning, and display scaling never change them. Every edit creates a new
// document snapshot for undo, and the latest snapshot is saved to edits.json shortly
// after each change and when the window closes. original.png is never written.
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { type CaptureMetadata, describeSource } from './captures';
import { AutoSaver, type SaveState } from './editor/autosave.ts';
import {
  clampCrop,
  containsPoint,
  cropFromDrag,
  cropHandleAt,
  cropHandlePositions,
  effectiveCrop,
  fullImageBox,
  moveCrop,
  resizeCrop,
  sameBox,
} from './editor/crop.ts';
import {
  type BoxHandle,
  type Handle,
  annotationAt,
  annotationBounds,
  annotationFromDrag,
  handleAt,
  handlePositions,
  isTooSmall,
  moveAnnotation,
  resizeAnnotation,
} from './editor/geometry.ts';
import { type History, canRedo, canUndo, commit, createHistory, redo, undo } from './editor/history.ts';
import {
  type Annotation,
  type Box,
  DEFAULT_STYLE,
  type EditsDocument,
  type EditsFile,
  type Point,
  type Style,
  addAnnotation,
  emptyDocument,
  findAnnotation,
  isBoxAnnotation,
  isBoxKind,
  newAnnotationId,
  parseEdits,
  removeAnnotation,
  replaceAnnotation,
  restyleAnnotation,
  sameStyle,
  sanitizeStyle,
  serializeEdits,
  supportsFill,
  setCrop,
} from './editor/model.ts';
import { canvasToPng, renderEditedImage } from './editor/export.ts';
import { drawAnnotations } from './editor/render.ts';
import * as labelTools from './editor/label-tools.ts';
import { TextField, isTypingTarget } from './editor/text-field.ts';
import {
  type Size,
  type Viewport,
  fitViewportToRegion,
  imageToScreen,
  panBy,
  screenToImage,
  steppedZoom,
  viewportAtZoomOnRegion,
  zoomAt,
  zoomLevel,
} from './editor/viewport.ts';

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const title = element<HTMLSpanElement>('#capture-title');
const details = element<HTMLSpanElement>('#capture-details');
const errorMessage = element<HTMLParagraphElement>('#editor-error');
const stage = element<HTMLDivElement>('#stage');
const canvas = element<HTMLCanvasElement>('#canvas');
const context = canvas.getContext('2d')!;
const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('button.tool')];
const colorInput = element<HTMLInputElement>('#style-color');
const widthSelect = element<HTMLSelectElement>('#style-width');
const fillCheckbox = element<HTMLInputElement>('#style-fill');
const deleteButton = element<HTMLButtonElement>('#delete');
const resetCropButton = element<HTMLButtonElement>('#reset-crop');
const cropHint = element<HTMLSpanElement>('#crop-hint');
const undoButton = element<HTMLButtonElement>('#undo');
const redoButton = element<HTMLButtonElement>('#redo');
const zoomOutButton = element<HTMLButtonElement>('#zoom-out');
const zoomInButton = element<HTMLButtonElement>('#zoom-in');
const zoomFitButton = element<HTMLButtonElement>('#zoom-fit');
const zoomActualButton = element<HTMLButtonElement>('#zoom-actual');
const zoomLabel = element<HTMLSpanElement>('#zoom-level');
const saveStatus = element<HTMLSpanElement>('#save-status');
const copyButton = element<HTMLButtonElement>('#copy-image');
const exportButton = element<HTMLButtonElement>('#export-png');
const fontSizeSelect = element<HTMLSelectElement>('#font-size');
const textFieldElement = element<HTMLTextAreaElement>('#text-field');

/** Size of the selection handles, in CSS pixels. */
const HANDLE_SIZE = 8;
/** Extra reach around thin shapes when clicking, in CSS pixels. */
const CLICK_TOLERANCE = 4;
/** Drags shorter than this (in CSS pixels) draw nothing: they were meant as clicks. */
const MINIMUM_DRAW_SIZE = 4;
const SAVE_DELAY_MS = 500;
const CLOSE_SAVE_TIMEOUT_MS = 5000;

type Tool = 'select' | 'rectangle' | 'ellipse' | 'arrow' | 'line' | 'highlight' | 'blur' | 'pixelate' | labelTools.LabelTool | 'crop';
/** Tools that draw a new shape annotation by dragging. */
type DrawingTool = Exclude<Tool, 'select' | 'crop' | labelTools.LabelTool>;

/** What the pointer is doing while a button is held down. Resizing and drawing remember
 * the last pointer position, so pressing or releasing Shift mid-drag can redo the shape. */
type Gesture =
  | { kind: 'pan'; last: Point }
  | { kind: 'move'; original: Annotation; start: Point }
  | { kind: 'resize'; original: Annotation; handle: Handle; last?: Point }
  | { kind: 'draw'; template: Annotation; start: Point; last?: Point }
  /** Text, callout, or step tool: acts when the button is released (see label-tools.ts). */
  | { kind: 'place'; template: labelTools.LabelTemplate; start: Point; dragged: boolean }
  // Crop tool gestures. `original` is the crop rectangle when the drag began, restored
  // if the drag is cancelled.
  | { kind: 'crop-resize'; original: Box; handle: BoxHandle }
  | { kind: 'crop-move'; original: Box; start: Point }
  | { kind: 'crop-draw'; original: Box; start: Point };

// ---- Editor state ----

let captureId = '';
let image: HTMLImageElement | null = null;
let imageSize: Size = { width: 1, height: 1 };
let history: History<EditsDocument> = createHistory(emptyDocument());
/** An edit in progress (dragging, picking a colour). Shown, but not yet an undo step. */
let draft: EditsDocument | null = null;
let selectedId: string | null = null;
let tool: Tool = 'select';
/**
 * The crop rectangle being adjusted while the Crop tool is active (image pixels), or null
 * otherwise. It becomes an edit (one undo step) only when the crop is applied: by
 * pressing Enter, double-clicking, or switching to another tool. Esc throws it away.
 */
let cropEdit: Box | null = null;
/** Style for new annotations, remembered in settings.json between sessions. */
let defaultStyle: Style = DEFAULT_STYLE;
let viewport: Viewport = { scale: 1, offsetX: 0, offsetY: 0 };
/** While true, the view refits whenever the window changes size. Zooming or panning ends it. */
let fitMode = true;
let gesture: (Gesture & { pointerId: number }) | null = null;
let spaceHeld = false;
/** Set when the edits cannot be safely edited and saved (e.g. written by a newer version). */
let readOnly = false;
let renderQueued = false;
/** Font size for new text, callouts, and steps, in image pixels. */
let defaultFontSize = labelTools.loadDefaultFontSize();
/** The text box or callout being typed into, shown in place of its saved version. */
let textEdit: labelTools.TextEdit | null = null;

const saver = new AutoSaver<EditsFile>({
  delay: SAVE_DELAY_MS,
  save: (edits) => invoke('save_edits', { id: captureId, edits }),
  onStateChange: showSaveState,
});

const currentDocument = () => labelTools.withTextEdit(draft ?? history.present, textEdit);
const selectedAnnotation = () => findAnnotation(currentDocument(), selectedId);
const pixelRatio = () => window.devicePixelRatio || 1;
/** The applied crop, or the whole image when there is none. */
const appliedCrop = () => effectiveCrop(imageSize, currentDocument().crop);
/** What Fit and 100% centre on: the whole image while cropping (so the crop can grow),
 * otherwise the cropped area. */
const focusRegion = () => (tool === 'crop' ? fullImageBox(imageSize) : appliedCrop());

function showError(error: unknown) {
  errorMessage.hidden = false;
  errorMessage.textContent = String(error);
}

function showSaveState(state: SaveState, error?: unknown) {
  saveStatus.classList.toggle('failed', state === 'failed');
  saveStatus.textContent =
    state === 'saved' ? 'All changes saved' : state === 'failed' ? `Could not save: ${String(error)}` : 'Saving…';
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

/** Matches the canvas's pixel buffer to its on-screen size in device pixels, so the
 * drawing stays sharp on scaled displays (one canvas pixel per screen pixel). */
function resizeCanvas() {
  const ratio = pixelRatio();
  const view = viewSize();
  const width = Math.max(1, Math.round(view.width * ratio));
  const height = Math.max(1, Math.round(view.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (fitMode) viewport = fitViewportToRegion(focusRegion(), viewSize(), ratio);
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
  const visible = tool === 'crop' ? fullImageBox(imageSize) : appliedCrop();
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
  const selected = selectedAnnotation();
  if (selected) drawSelection(selected);
  if (textEdit) textField.place(labelTools.textFieldPlacement(textEdit.annotation, viewport));
  if (tool === 'crop' && cropEdit) drawCropFrame(cropEdit);

  zoomLabel.textContent = `${Math.round(zoomLevel(viewport, ratio) * 100)}%`;
}

function drawSelection(annotation: Annotation) {
  context.save();
  context.lineWidth = 1;
  // Labels are outlined by their box (a callout's bubble, without the tail).
  const outline = labelTools.selectionOutline(annotation) ?? (isBoxAnnotation(annotation) ? annotationBounds(annotation) : null);
  if (outline) {
    const bounds = outline;
    const topLeft = imageToScreen(viewport, bounds);
    const bottomRight = imageToScreen(viewport, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    context.setLineDash([4, 3]);
    context.strokeStyle = '#0969da';
    context.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
    context.setLineDash([]);
  }
  for (const { point } of handlePositions(annotation)) {
    const { x, y } = imageToScreen(viewport, point);
    context.fillStyle = '#fff';
    context.strokeStyle = '#0969da';
    context.fillRect(x - HANDLE_SIZE / 2, y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    context.strokeRect(x - HANDLE_SIZE / 2 + 0.5, y - HANDLE_SIZE / 2 + 0.5, HANDLE_SIZE - 1, HANDLE_SIZE - 1);
  }
  context.restore();
}

/** Darkens the image outside the crop rectangle and draws its frame, handles, and size. */
function drawCropFrame(crop: Box) {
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

// ---- Edits and history ----

/** Records a finished edit as one undo step and saves it. */
function commitEdit(next: EditsDocument) {
  draft = null;
  // A click without dragging, or re-picking the same colour, is not an edit.
  if (JSON.stringify(next) === JSON.stringify(history.present)) {
    requestRender();
    return;
  }
  history = commit(history, next);
  documentChanged();
}

/** Called whenever the committed document changes (edit, undo, or redo). */
function documentChanged() {
  if (selectedId !== null && !findAnnotation(history.present, selectedId)) selectedId = null;
  // Undo and redo can change the crop while the Crop tool is open; show the new one.
  if (tool === 'crop' && !gesture) cropEdit = appliedCrop();
  if (fitMode) viewport = fitViewportToRegion(focusRegion(), viewSize(), pixelRatio());
  if (!readOnly) saver.schedule(serializeEdits(history.present));
  updateControls();
  requestRender();
}

function undoEdit() {
  if (gesture || !canUndo(history)) return;
  draft = null;
  history = undo(history);
  documentChanged();
}

function redoEdit() {
  if (gesture || !canRedo(history)) return;
  draft = null;
  history = redo(history);
  documentChanged();
}

function deleteSelected() {
  if (gesture || readOnly || selectedId === null) return;
  const id = selectedId;
  selectedId = null;
  commitEdit(removeAnnotation(history.present, id));
}

function select(id: string | null) {
  selectedId = id;
  updateControls();
  requestRender();
}

// ---- Toolbar ----

function setTool(next: Tool) {
  if (gesture || (readOnly && next !== 'select')) return;
  const leavingCrop = tool === 'crop' && next !== 'crop';
  const enteringCrop = tool !== 'crop' && next === 'crop';
  // Switching away from the Crop tool applies the crop being adjusted.
  if (leavingCrop) applyCrop();
  if (enteringCrop) {
    if (draft) commitEdit(draft);
    select(null);
    cropEdit = appliedCrop();
  }
  tool = next;
  if (leavingCrop) cropEdit = null;
  if (leavingCrop || enteringCrop) {
    // The view switches between the whole image (cropping) and the cropped area.
    if (fitMode) viewport = fitViewportToRegion(focusRegion(), viewSize(), pixelRatio());
    requestRender();
  }
  updateControls();
  updateCursor(null);
}

/** Records the crop being adjusted as one undo step. A crop covering the whole image
 * removes the crop. Annotations are left exactly where they are. */
function applyCrop() {
  if (!cropEdit || readOnly) return;
  const next = clampCrop(cropEdit, imageSize);
  // Unchanged (also when the saved crop is merely written differently): no undo step.
  if (sameBox(next ?? fullImageBox(imageSize), appliedCrop())) return;
  commitEdit(setCrop(history.present, next));
}

/** Esc in the Crop tool: forget the adjustments and go back to Select. */
function cancelCrop() {
  if (gesture) return;
  cropEdit = null;
  setTool('select');
}

/** The Reset crop button: removes the crop (one undo step). The original was never cut. */
function resetCrop() {
  if (gesture || readOnly || !history.present.crop) return;
  commitEdit(setCrop(history.present, undefined));
  if (tool === 'crop') cropEdit = fullImageBox(imageSize);
  requestRender();
}

/** Shows the selected annotation's style, or the style for new annotations. */
function updateControls() {
  for (const button of toolButtons) {
    button.setAttribute('aria-checked', String(button.dataset.tool === tool));
    button.disabled = readOnly && button.dataset.tool !== 'select';
  }
  const style = selectedAnnotation()?.style ?? defaultStyle;
  colorInput.value = style.color;
  const width = String(style.strokeWidth);
  if (![...widthSelect.options].some((option) => option.value === width)) {
    widthSelect.add(new Option(width, width));
  }
  widthSelect.value = width;
  // Only closed shapes can be filled; for others the box shows the default for new shapes.
  const selected = selectedAnnotation();
  const canFill = !selected || supportsFill(selected.kind);
  fillCheckbox.checked = (canFill ? style : defaultStyle).fill === true;
  colorInput.disabled = readOnly;
  widthSelect.disabled = readOnly;
  fillCheckbox.disabled = readOnly || !canFill;
  labelTools.showFontSize(fontSizeSelect, selected && 'fontSize' in selected ? selected.fontSize : defaultFontSize);
  fontSizeSelect.disabled = readOnly;
  deleteButton.disabled = readOnly || selectedId === null;
  resetCropButton.disabled = readOnly || !history.present.crop;
  cropHint.hidden = tool !== 'crop';
  undoButton.disabled = readOnly || !canUndo(history);
  redoButton.disabled = readOnly || !canRedo(history);
}

/**
 * Applies a style change from the toolbar. It becomes the style for new annotations
 * (and is remembered for later sessions) and restyles the selected annotation.
 * `final` is false while the colour picker is still open: the change is then only
 * previewed, so picking a colour is a single undo step.
 */
function changeStyle(change: Partial<Style>, final: boolean) {
  if (readOnly) return;
  const selected = findAnnotation(history.present, selectedId);
  if (selected) {
    const restyled = replaceAnnotation(history.present, restyleAnnotation(selected, change));
    if (final) commitEdit(restyled);
    else {
      draft = restyled;
      requestRender();
    }
  }
  if (final) {
    const next = sanitizeStyle({ ...defaultStyle, ...change }, defaultStyle);
    if (!sameStyle(next, defaultStyle)) {
      defaultStyle = next;
      invoke<Style>('set_editor_style', { style: next }).catch(showError);
    }
  }
}

// ---- Copy and export ----

/** Set while a copy or export runs, so a held-down shortcut doesn't start several. */
let exporting = false;

/** Shows the outcome of a copy or export where the save state is normally shown. */
function showExportStatus(message: string, failed = false) {
  saveStatus.classList.toggle('failed', failed);
  saveStatus.textContent = message;
}

/**
 * Flattens the original and the annotations as the editor shows them into PNG bytes at
 * the original's resolution. Only reads the editor's state: nothing is saved, so
 * edits.json and original.png are left alone.
 */
async function editedImagePng(): Promise<Uint8Array> {
  if (!image) throw new Error('The capture has not loaded yet');
  // The applied crop (TASK-10) limits the output; without one the whole image is exported.
  const document = currentDocument();
  return canvasToPng(renderEditedImage(image, document.annotations, document.crop));
}

/** Runs a copy or export with its button disabled and reports the result. */
async function runExport(action: () => Promise<string | null>, failurePrefix: string) {
  if (exporting || !image || gesture) return;
  exporting = true;
  copyButton.disabled = exportButton.disabled = true;
  try {
    const message = await action();
    if (message) showExportStatus(message);
  } catch (error) {
    showExportStatus(`${failurePrefix}: ${String(error)}`, true);
  } finally {
    exporting = false;
    copyButton.disabled = exportButton.disabled = false;
  }
}

function copyImage() {
  void runExport(async () => {
    showExportStatus('Copying…');
    // A Uint8Array as the argument is sent as the raw request body, not as JSON.
    await invoke('copy_png_to_clipboard', await editedImagePng());
    return 'Copied to the clipboard';
  }, 'Could not copy');
}

function exportImage() {
  void runExport(async () => {
    showExportStatus('Exporting…');
    const png = await editedImagePng();
    // Rust shows the save dialog, so the page never handles file paths itself.
    const path = await invoke<string | null>('export_png', png, { headers: { 'capture-id': captureId } });
    if (path === null) {
      showExportStatus('Export cancelled');
      return null;
    }
    return `Exported to ${path}`;
  }, 'Could not export');
}

/** Applies a font size from the toolbar to new labels (remembered) and the selected label. */
function changeFontSize(size: number) {
  if (readOnly) return;
  defaultFontSize = labelTools.saveDefaultFontSize(size);
  const selected = findAnnotation(history.present, selectedId);
  if (selected && 'fontSize' in selected) commitEdit(replaceAnnotation(history.present, { ...selected, fontSize: defaultFontSize }));
  else updateControls();
}

// ---- Typing text into text boxes and callouts ----

const textField = new TextField(
  textFieldElement,
  (text) => {
    if (!textEdit) return;
    textEdit = { ...textEdit, annotation: { ...textEdit.annotation, text } };
    // Grow the field right away, before the browser scrolls its text out of place.
    textField.place(labelTools.textFieldPlacement(textEdit.annotation, viewport));
    requestRender();
  },
  () => finishTextEdit(),
);

function beginTextEdit(edit: labelTools.TextEdit) {
  if (readOnly) return;
  if (draft) commitEdit(draft);
  textEdit = edit;
  selectedId = edit.annotation.id;
  textField.place(labelTools.textFieldPlacement(edit.annotation, viewport));
  textField.open(edit.annotation.text);
  updateControls();
  requestRender();
}

/** Ends typing: saves the text as one undo step, or removes the label if it is empty. */
function finishTextEdit() {
  if (!textEdit) return;
  const edit = textEdit;
  textEdit = null;
  textField.close();
  const next = labelTools.applyTextEdit(history.present, edit);
  commitEdit(next);
  select(findAnnotation(next, edit.annotation.id) ? edit.annotation.id : null);
}

/** What the text, callout, or step tool does when the button is released. */
function placeLabel(template: labelTools.LabelTemplate, start: Point, end: Point, dragged: boolean) {
  const action = labelTools.placeLabel(history.present, template, start, end, dragged, toImageDistance(CLICK_TOLERANCE));
  if (action.kind === 'edit') beginTextEdit(action.edit);
  else {
    commitEdit(addAnnotation(history.present, action.annotation));
    select(action.annotation.id);
  }
}

// ---- Zoom and pan ----

function fitToWindow() {
  fitMode = true;
  viewport = fitViewportToRegion(focusRegion(), viewSize(), pixelRatio());
  requestRender();
}

function actualSize() {
  fitMode = false;
  viewport = viewportAtZoomOnRegion(focusRegion(), viewSize(), pixelRatio(), 1);
  requestRender();
}

function zoomTo(zoom: number, anchor: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) {
  fitMode = false;
  viewport = zoomAt(viewport, pixelRatio(), zoom, anchor);
  requestRender();
}

function zoomStep(direction: 1 | -1) {
  zoomTo(steppedZoom(zoomLevel(viewport, pixelRatio()), direction));
}

function pan(dx: number, dy: number) {
  fitMode = false;
  viewport = panBy(viewport, dx, dy);
  requestRender();
}

// ---- Pointer input ----

/** Pointer position in CSS pixels relative to the canvas. */
function screenPoint(event: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

const imagePoint = (event: MouseEvent) => screenToImage(viewport, screenPoint(event));
/** A distance in CSS pixels, converted to image pixels at the current zoom. */
const toImageDistance = (cssPixels: number) => cssPixels / viewport.scale;

/** The handle of the selected annotation under the pointer, if any. */
function selectedHandleAt(point: Point): Handle | undefined {
  const selected = selectedAnnotation();
  return selected ? handleAt(selected, point, toImageDistance(HANDLE_SIZE / 2 + 2)) : undefined;
}

/** The annotation under the pointer. Annotations hidden by the crop cannot be picked. */
function visibleAnnotationAt(point: Point): Annotation | undefined {
  if (!containsPoint(appliedCrop(), point)) return undefined;
  return annotationAt(history.present.annotations, point, toImageDistance(CLICK_TOLERANCE));
}

/** The crop handle under the pointer while the Crop tool is active. */
function cropHandleUnder(point: Point): BoxHandle | undefined {
  return cropEdit ? cropHandleAt(cropEdit, point, toImageDistance(HANDLE_SIZE / 2 + 2)) : undefined;
}

/** Whether pressing at `point` would move the crop rectangle (rather than draw a new one). */
function canMoveCropAt(point: Point): boolean {
  return cropEdit !== null && containsPoint(cropEdit, point) && !sameBox(cropEdit, fullImageBox(imageSize));
}

function newAnnotationTemplate(kind: DrawingTool): Annotation {
  const style = { ...defaultStyle };
  // Lines and arrows cannot be filled, so they do not carry the fill choice.
  if (!supportsFill(kind)) delete style.fill;
  if (isBoxKind(kind)) return { id: newAnnotationId(), kind, x: 0, y: 0, width: 0, height: 0, style };
  return { id: newAnnotationId(), kind, start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, style };
}

/**
 * Updates the shape being resized or drawn for the pointer at `point` (image pixels).
 * `constrain` is whether Shift is held: lines and arrows snap to 45 degrees, rectangles
 * and ellipses become squares and circles.
 */
function updateShapeGesture(point: Point, constrain: boolean) {
  if (gesture?.kind === 'resize') {
    gesture.last = point;
    draft = replaceAnnotation(history.present, resizeAnnotation(gesture.original, gesture.handle, point, constrain));
  } else if (gesture?.kind === 'draw') {
    gesture.last = point;
    draft = addAnnotation(history.present, annotationFromDrag(gesture.template, gesture.start, point, constrain));
  } else {
    return;
  }
  requestRender();
}

/** Pressing or releasing Shift mid-drag reshapes at once, without waiting for the mouse to move. */
function shiftChanged(held: boolean) {
  if ((gesture?.kind === 'resize' || gesture?.kind === 'draw') && gesture.last) updateShapeGesture(gesture.last, held);
}

function startGesture(event: PointerEvent, next: Gesture) {
  gesture = { ...next, pointerId: event.pointerId };
  canvas.setPointerCapture(event.pointerId);
  updateCursor(null);
}

canvas.addEventListener('pointerdown', (event) => {
  if (gesture || !image) return;
  // Clicking outside the text being typed finishes it, and does nothing else.
  if (textEdit) {
    finishTextEdit();
    return;
  }
  // A colour still being previewed becomes a real edit before anything else happens.
  if (draft) commitEdit(draft);

  const wantsPan = event.button === 1 || (event.button === 0 && (spaceHeld || readOnly));
  if (wantsPan) {
    event.preventDefault();
    startGesture(event, { kind: 'pan', last: screenPoint(event) });
    return;
  }
  if (event.button !== 0) return;

  const point = imagePoint(event);
  if (tool === 'crop') {
    if (!cropEdit) return;
    const cropHandle = cropHandleUnder(point);
    if (cropHandle) startGesture(event, { kind: 'crop-resize', original: cropEdit, handle: cropHandle });
    else if (canMoveCropAt(point)) startGesture(event, { kind: 'crop-move', original: cropEdit, start: point });
    else startGesture(event, { kind: 'crop-draw', original: cropEdit, start: point });
    return;
  }
  const handle = selectedHandleAt(point);
  const selected = selectedAnnotation();
  if (handle && selected) {
    startGesture(event, { kind: 'resize', original: selected, handle });
    return;
  }
  if (labelTools.isLabelTool(tool)) {
    const template = labelTools.newLabelTemplate(tool, defaultStyle, defaultFontSize);
    startGesture(event, { kind: 'place', template, start: point, dragged: false });
    return;
  }
  if (tool !== 'select') {
    select(null);
    startGesture(event, { kind: 'draw', template: newAnnotationTemplate(tool), start: point });
    return;
  }
  const hit = visibleAnnotationAt(point);
  if (hit) {
    select(hit.id);
    startGesture(event, { kind: 'move', original: hit, start: point });
  } else {
    // Dragging the empty canvas pans, which is handy without a mouse wheel.
    select(null);
    startGesture(event, { kind: 'pan', last: screenPoint(event) });
  }
});

canvas.addEventListener('pointermove', (event) => {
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
    case 'move': {
      const moved = moveAnnotation(gesture.original, point.x - gesture.start.x, point.y - gesture.start.y);
      draft = replaceAnnotation(history.present, moved);
      break;
    }
    case 'resize':
    case 'draw':
      updateShapeGesture(point, event.shiftKey);
      return;
    case 'place':
      // Only callouts are dragged: from the point to point at, to where the bubble goes.
      gesture.dragged ||= Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) >= toImageDistance(MINIMUM_DRAW_SIZE);
      if (gesture.template.kind === 'callout' && gesture.dragged) {
        draft = addAnnotation(history.present, labelTools.calloutPreview(gesture.template, gesture.start, point));
      }
      break;
    case 'crop-resize':
      cropEdit = resizeCrop(gesture.original, gesture.handle, point, imageSize);
      break;
    case 'crop-move':
      cropEdit = moveCrop(gesture.original, point.x - gesture.start.x, point.y - gesture.start.y, imageSize);
      break;
    case 'crop-draw': {
      // A press without a real drag keeps the current crop rectangle.
      const dragged = Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) >= toImageDistance(MINIMUM_DRAW_SIZE);
      cropEdit = dragged ? cropFromDrag(gesture.start, point, imageSize) : gesture.original;
      break;
    }
  }
  requestRender();
});

function endGesture(event: PointerEvent, cancelled: boolean) {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const finished = gesture;
  gesture = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);

  if (finished.kind === 'place') {
    draft = null;
    if (!cancelled) placeLabel(finished.template, finished.start, imagePoint(event), finished.dragged);
  } else if (finished.kind === 'crop-resize' || finished.kind === 'crop-move' || finished.kind === 'crop-draw') {
    // The crop rectangle stays adjustable until it is applied (see applyCrop).
    if (cancelled) cropEdit = finished.original;
  } else if (cancelled || !draft) {
    draft = null;
  } else if (finished.kind === 'draw') {
    const drawn = findAnnotation(draft, finished.template.id);
    if (drawn && !isTooSmall(drawn, toImageDistance(MINIMUM_DRAW_SIZE))) {
      commitEdit(draft);
      select(drawn.id);
    } else {
      draft = null;
    }
  } else {
    commitEdit(draft);
  }
  updateCursor(event);
  requestRender();
}

canvas.addEventListener('pointerup', (event) => endGesture(event, false));
canvas.addEventListener('pointercancel', (event) => endGesture(event, true));
// Double-clicking while cropping applies the crop, like Enter.
canvas.addEventListener('dblclick', () => {
  if (tool === 'crop' && !gesture) setTool('select');
});
// Stop the middle button from starting the browser's auto-scroll.
canvas.addEventListener('mousedown', (event) => {
  if (event.button === 1) event.preventDefault();
});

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

function updateCursor(event: PointerEvent | null) {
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
  } else if (spaceHeld || readOnly) {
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

// Wheel scrolls the view; Ctrl+wheel (and touchpad pinch, which arrives as Ctrl+wheel) zooms
// around the pointer. `passive: false` is needed to stop the page itself from zooming.
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    if (!image) return;
    // Mouse wheels may report lines instead of pixels.
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    if (event.ctrlKey) {
      const factor = Math.exp(-event.deltaY * unit * 0.002);
      zoomTo(zoomLevel(viewport, pixelRatio()) * factor, screenPoint(event));
    } else if (event.shiftKey && event.deltaX === 0) {
      pan(-event.deltaY * unit, 0);
    } else {
      pan(-event.deltaX * unit, -event.deltaY * unit);
    }
  },
  { passive: false },
);

// ---- Keyboard ----

// Double-clicking a text box or callout with Select edits its text.
canvas.addEventListener('dblclick', (event) => {
  if (readOnly || tool !== 'select' || textEdit || !image) return;
  const edit = labelTools.textEditAt(history.present, imagePoint(event), toImageDistance(CLICK_TOLERANCE));
  if (edit) beginTextEdit(edit);
});

window.addEventListener('keydown', (event) => {
  // Shortcuts must not fire while the user types into a text box or a toolbar control.
  if (isTypingTarget(event.target)) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  let handled = true;
  if (ctrl && key === 'z' && !event.shiftKey) undoEdit();
  else if (ctrl && (key === 'y' || (key === 'z' && event.shiftKey))) redoEdit();
  else if (ctrl && key === '0') fitToWindow();
  else if (ctrl && key === '1') actualSize();
  else if (ctrl && (key === '=' || key === '+')) zoomStep(1);
  else if (ctrl && key === '-') zoomStep(-1);
  else if (ctrl && key === 'c' && !event.shiftKey) copyImage();
  else if (ctrl && key === 's' && !event.shiftKey) exportImage();
  else if (ctrl) handled = false;
  else if (key === 'delete' || key === 'backspace') deleteSelected();
  else if (key === 'escape' && tool === 'crop') cancelCrop();
  else if (key === 'escape') select(null);
  // Enter applies the crop. Handling it here (and preventing the default below) also
  // stops Enter from clicking a toolbar button that still has the focus.
  else if (key === 'enter' && tool === 'crop') setTool('select');
  else if (key === 'v') setTool('select');
  else if (key === 'r') setTool('rectangle');
  else if (key === 'a') setTool('arrow');
  else if (key === 'l') setTool('line');
  else if (key === 'e') setTool('ellipse');
  else if (key === 'b') setTool('blur');
  else if (key === 'p') setTool('pixelate');
  else if (key === 'h') setTool('highlight');
  else if (key === 't') setTool('text');
  else if (key === 'k') setTool('callout');
  else if (key === 'n') setTool('step');
  else if (key === 'c') setTool('crop');
  else if (key === 'shift') {
    shiftChanged(true);
    handled = false;
  } else if (key === ' ') {
    spaceHeld = true;
    updateCursor(null);
  } else handled = false;
  if (handled) event.preventDefault();
});

window.addEventListener('keyup', (event) => {
  if (event.key === 'Shift') shiftChanged(false);
  if (event.key === ' ') {
    spaceHeld = false;
    updateCursor(null);
  }
});

window.addEventListener('blur', () => {
  spaceHeld = false;
});

// ---- Toolbar wiring ----

for (const button of toolButtons) {
  button.addEventListener('click', () => setTool(button.dataset.tool as Tool));
}
// `input` fires while the colour picker is open (preview); `change` when a colour is chosen.
colorInput.addEventListener('input', () => changeStyle({ color: colorInput.value }, false));
colorInput.addEventListener('change', () => changeStyle({ color: colorInput.value }, true));
widthSelect.addEventListener('change', () => {
  changeStyle({ strokeWidth: Number(widthSelect.value) }, true);
  widthSelect.blur(); // give the keyboard shortcuts back to the canvas
});
fillCheckbox.addEventListener('change', () => {
  changeStyle({ fill: fillCheckbox.checked }, true);
  fillCheckbox.blur(); // give the keyboard shortcuts back to the canvas
});
fontSizeSelect.addEventListener('change', () => {
  changeFontSize(Number(fontSizeSelect.value));
  fontSizeSelect.blur(); // give the keyboard shortcuts back to the canvas
});
deleteButton.addEventListener('click', deleteSelected);
resetCropButton.addEventListener('click', resetCrop);
undoButton.addEventListener('click', undoEdit);
redoButton.addEventListener('click', redoEdit);
zoomInButton.addEventListener('click', () => zoomStep(1));
zoomOutButton.addEventListener('click', () => zoomStep(-1));
zoomFitButton.addEventListener('click', fitToWindow);
zoomActualButton.addEventListener('click', actualSize);
copyButton.addEventListener('click', copyImage);
exportButton.addEventListener('click', exportImage);

new ResizeObserver(resizeCanvas).observe(stage);
// The stage never scrolls (panning moves the drawing instead), but the browser would
// scroll it to keep the text field's caret in view when typing near the window's edge.
stage.addEventListener('scroll', () => {
  stage.scrollTop = 0;
  stage.scrollLeft = 0;
});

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
watchPixelRatio();

// ---- Closing ----

const timeout = (ms: number) =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Saving took too long')), ms));

// Save before the window goes away. Once a page listens for this, Tauri waits for the
// handler and then closes the window, unless the handler calls `preventDefault()`.
void getCurrentWindow().onCloseRequested(async (event) => {
  finishTextEdit();
  if (draft && !gesture) commitEdit(draft);
  // Closing while cropping keeps the crop as shown, like switching tools does.
  if (tool === 'crop' && !gesture) applyCrop();
  try {
    await Promise.race([saver.flush(), timeout(CLOSE_SAVE_TIMEOUT_MS)]);
  } catch (error) {
    if (!window.confirm(`Your latest edits could not be saved (${String(error)}). Close anyway?`)) {
      event.preventDefault();
    }
  }
});

// ---- Loading ----

async function openCapture(id: string) {
  captureId = id;
  const [capture, rawEdits, protocolUrl, savedStyle] = await Promise.all([
    invoke<CaptureMetadata>('get_capture', { id }),
    invoke<unknown>('load_edits', { id }),
    invoke<string>('snapshot_protocol_url'),
    invoke<Style>('get_editor_style').catch(() => DEFAULT_STYLE),
  ]);
  title.textContent = new Date(capture.capturedAt).toLocaleString();
  details.textContent = `${capture.width} × ${capture.height} · ${describeSource(capture.source)}`;
  defaultStyle = sanitizeStyle(savedStyle);

  const parsed = parseEdits(rawEdits);
  if (parsed.ok) {
    history = createHistory(parsed.document);
    if (parsed.skipped > 0) {
      showError(`${parsed.skipped} saved annotation(s) could not be read and will be dropped when this capture is edited.`);
    }
    const count = parsed.document.annotations.length;
    saveStatus.textContent = rawEdits === null ? 'No edits yet' : `${count} annotation${count === 1 ? '' : 's'} loaded`;
  } else {
    readOnly = true;
    showError(parsed.reason);
  }

  const loaded = new Image();
  // The image comes from another origin (the snapshot protocol). Requesting it in CORS
  // mode, which the protocol allows, keeps the canvas readable (not "tainted"), so
  // export and blur can read its pixels back with getImageData or toBlob.
  loaded.crossOrigin = 'anonymous';
  loaded.src = `${protocolUrl}original/${capture.id}`;
  await loaded.decode();
  image = loaded;
  imageSize = { width: loaded.naturalWidth, height: loaded.naturalHeight };
  updateControls();
  fitToWindow();
  resizeCanvas();
}

updateControls();
const id = new URLSearchParams(window.location.search).get('id');
if (id) {
  openCapture(id).catch(showError);
} else {
  showError('No capture was given to open.');
}
