// The window's controls outside the inspector: the tool rail, the Crop tool's apply and
// cancel, and the top and status bars (undo, redo, zoom, Copy, Export). The style
// controls are in the inspector panel (inspector.ts).
import { copyImage, exportImage } from './copy-export.ts';
import { clampCrop, fullImageBox, sameBox } from './crop.ts';
import { ui } from './dom.ts';
import { commitEdit, redoEdit, select, undoEdit } from './edits.ts';
import { canRedo, canUndo } from './history.ts';
import { installInspector, updateInspector } from './inspector.ts';
import { setCrop } from './model.ts';
import { updateCursor } from './pointer.ts';
import { type Tool, appliedCrop, state } from './state.ts';
import { actualSize, fitToWindow, refitIfFitting, requestRender, zoomStep } from './view.ts';

export function setTool(next: Tool) {
  if (state.gesture || (state.readOnly && next !== 'select')) return;
  const leavingCrop = state.tool === 'crop' && next !== 'crop';
  const enteringCrop = state.tool !== 'crop' && next === 'crop';
  // Switching away from the Crop tool applies the crop being adjusted.
  if (leavingCrop) applyCrop();
  if (enteringCrop) {
    if (state.draft) commitEdit(state.draft);
    select(null);
    state.cropEdit = appliedCrop();
  }
  state.tool = next;
  if (leavingCrop) state.cropEdit = null;
  if (leavingCrop || enteringCrop) {
    // The view switches between the whole image (cropping) and the cropped area.
    refitIfFitting();
    requestRender();
  }
  updateControls();
  updateCursor(null);
}

/** Records the crop being adjusted as one undo step. A crop covering the whole image
 * removes the crop. Annotations are left exactly where they are. */
export function applyCrop() {
  if (!state.cropEdit || state.readOnly) return;
  const next = clampCrop(state.cropEdit, state.imageSize);
  // Unchanged (also when the saved crop is merely written differently): no undo step.
  if (sameBox(next ?? fullImageBox(state.imageSize), appliedCrop())) return;
  commitEdit(setCrop(state.history.present, next));
}

/** Esc in the Crop tool: forget the adjustments and go back to Select. */
export function cancelCrop() {
  if (state.gesture) return;
  state.cropEdit = null;
  setTool('select');
}

/** The Reset crop button: removes the crop (one undo step). The original was never cut. */
function resetCrop() {
  if (state.gesture || state.readOnly || !state.history.present.crop) return;
  commitEdit(setCrop(state.history.present, undefined));
  if (state.tool === 'crop') state.cropEdit = fullImageBox(state.imageSize);
  requestRender();
}

/** Brings every control up to date: the active tool, the buttons, and the inspector. */
export function updateControls() {
  const { readOnly } = state;
  for (const button of ui.toolButtons) {
    button.setAttribute('aria-checked', String(button.dataset.tool === state.tool));
    button.disabled = readOnly && button.dataset.tool !== 'select';
  }
  ui.resetCropButton.disabled = readOnly || !state.history.present.crop;
  ui.cropHint.hidden = state.tool !== 'crop';
  ui.undoButton.disabled = readOnly || !canUndo(state.history);
  ui.redoButton.disabled = readOnly || !canRedo(state.history);
  updateInspector();
}

export function installToolbar() {
  for (const button of ui.toolButtons) {
    button.addEventListener('click', () => {
      setTool(button.dataset.tool as Tool);
      button.blur(); // give the keyboard shortcuts back to the canvas
    });
  }
  installInspector();
  ui.resetCropButton.addEventListener('click', resetCrop);
  ui.undoButton.addEventListener('click', undoEdit);
  ui.redoButton.addEventListener('click', redoEdit);
  ui.zoomInButton.addEventListener('click', () => zoomStep(1));
  ui.zoomOutButton.addEventListener('click', () => zoomStep(-1));
  ui.zoomFitButton.addEventListener('click', fitToWindow);
  ui.zoomActualButton.addEventListener('click', actualSize);
  ui.copyButton.addEventListener('click', copyImage);
  ui.exportButton.addEventListener('click', exportImage);
}
