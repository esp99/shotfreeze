// The toolbar: tool choice, the Crop tool's apply and cancel, style and font size, and
// the buttons' wiring.
import { invoke } from '@tauri-apps/api/core';
import { copyImage, exportImage } from './copy-export.ts';
import { clampCrop, fullImageBox, sameBox } from './crop.ts';
import { showError, ui } from './dom.ts';
import { commitEdit, deleteSelected, redoEdit, select, undoEdit } from './edits.ts';
import { canRedo, canUndo } from './history.ts';
import * as labelTools from './label-tools.ts';
import {
  type Annotation,
  type Style,
  contrastingTextColor,
  findAnnotation,
  isLabelAnnotation,
  replaceAnnotation,
  restyleAnnotation,
  sameStyle,
  sanitizeStyle,
  setCrop,
  styleOf,
} from './model.ts';
import { updateCursor } from './pointer.ts';
import { type Tool, appliedCrop, selectedAnnotation, state } from './state.ts';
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

/** Shows the selected annotation's style, or the style for new annotations. */
export function updateControls() {
  const { readOnly, defaultStyle } = state;
  for (const button of ui.toolButtons) {
    button.setAttribute('aria-checked', String(button.dataset.tool === state.tool));
    button.disabled = readOnly && button.dataset.tool !== 'select';
  }
  const selected = selectedAnnotation();
  const shown = selected ? toolbarStyle(selected) : defaultStyle;
  ui.colorInput.value = shown.color;
  const width = String(shown.strokeWidth);
  if (![...ui.widthSelect.options].some((option) => option.value === width)) {
    ui.widthSelect.add(new Option(width, width));
  }
  ui.widthSelect.value = width;
  // Only closed shapes can be filled; for others the box shows the default for new shapes.
  const canFill = !selected || selected.kind === 'rectangle' || selected.kind === 'ellipse';
  ui.fillCheckbox.checked = (canFill ? shown : defaultStyle).fill === true;
  ui.colorInput.disabled = readOnly;
  ui.widthSelect.disabled = readOnly || (selected !== undefined && isLabelAnnotation(selected));
  ui.fillCheckbox.disabled = readOnly || !canFill;
  labelTools.showFontSize(ui.fontSizeSelect, selected && 'fontSize' in selected ? selected.fontSize : state.defaultFontSize);
  ui.fontSizeSelect.disabled = readOnly;
  ui.deleteButton.disabled = readOnly || state.selectedId === null;
  ui.resetCropButton.disabled = readOnly || !state.history.present.crop;
  ui.cropHint.hidden = state.tool !== 'crop';
  ui.undoButton.disabled = readOnly || !canUndo(state.history);
  ui.redoButton.disabled = readOnly || !canRedo(state.history);
}

/**
 * Applies a style change from the toolbar. It becomes the style for new annotations
 * (and is remembered for later sessions) and restyles the selected annotation.
 * `final` is false while the colour picker is still open: the change is then only
 * previewed, so picking a colour is a single undo step.
 */
function changeStyle(change: Partial<Style>, final: boolean) {
  if (state.readOnly) return;
  const selected = findAnnotation(state.history.present, state.selectedId);
  if (selected) {
    const restyled = replaceAnnotation(state.history.present, restyleAnnotation(selected, fromToolbar(selected, change)));
    if (final) commitEdit(restyled);
    else {
      state.draft = restyled;
      requestRender();
    }
  }
  if (final) {
    const next = sanitizeStyle({ ...state.defaultStyle, ...change }, state.defaultStyle);
    if (!sameStyle(next, state.defaultStyle)) {
      state.defaultStyle = next;
      invoke<Style>('set_editor_style', { style: next }).catch(showError);
    }
  }
}

/**
 * The toolbar has one colour, one width and a Fill box, from before the richer style
 * model (TASK-32). These two functions map them onto an annotation's style: the colour is
 * a text box's text colour and a callout's or step's bubble colour, as it always was.
 */
function toolbarStyle(annotation: Annotation): Style {
  const style = styleOf(annotation);
  const shown: Style = { color: style.color, strokeWidth: style.strokeWidth };
  if (annotation.kind === 'text') shown.color = style.textColor ?? style.color;
  else if (annotation.kind === 'callout' || annotation.kind === 'step') shown.color = style.fillColor ?? style.color;
  else if (style.fillColor !== undefined) shown.fill = true;
  return shown;
}

function fromToolbar(annotation: Annotation, change: Partial<Style>): Partial<Style> {
  const style = styleOf(annotation);
  const result: Partial<Style> = {};
  if (change.color !== undefined) {
    const color = change.color;
    if (annotation.kind === 'text') result.textColor = color;
    else if (annotation.kind === 'callout' || annotation.kind === 'step') {
      Object.assign(result, { fillColor: color, textColor: contrastingTextColor(color) });
    } else {
      result.color = color;
      if (style.fillColor !== undefined) result.fillColor = color;
    }
  }
  if (change.strokeWidth !== undefined && !isLabelAnnotation(annotation)) result.strokeWidth = change.strokeWidth;
  if (change.fill !== undefined && (annotation.kind === 'rectangle' || annotation.kind === 'ellipse')) {
    Object.assign(result, change.fill ? { fillColor: style.color, fillOpacity: 1 } : { fillColor: undefined });
  }
  return result;
}

/** Applies a font size from the toolbar to new labels (remembered) and the selected label. */
function changeFontSize(size: number) {
  if (state.readOnly) return;
  state.defaultFontSize = labelTools.saveDefaultFontSize(size);
  const selected = findAnnotation(state.history.present, state.selectedId);
  if (selected && 'fontSize' in selected) {
    commitEdit(replaceAnnotation(state.history.present, { ...selected, fontSize: state.defaultFontSize }));
  } else updateControls();
}

export function installToolbar() {
  for (const button of ui.toolButtons) {
    button.addEventListener('click', () => setTool(button.dataset.tool as Tool));
  }
  const { colorInput, widthSelect, fillCheckbox, fontSizeSelect } = ui;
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
  ui.deleteButton.addEventListener('click', deleteSelected);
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
