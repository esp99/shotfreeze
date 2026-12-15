// Typing into text boxes and callouts, and placing new labels.
import { ui } from './dom.ts';
import { commitEdit, select } from './edits.ts';
import * as labelTools from './label-tools.ts';
import { type Point, addAnnotation, findAnnotation } from './model.ts';
import { CLICK_TOLERANCE, state } from './state.ts';
import { TextField } from './text-field.ts';
import { updateControls } from './toolbar.ts';
import { requestRender, toImageDistance } from './view.ts';

const textField = new TextField(
  ui.textFieldElement,
  (text) => {
    if (!state.textEdit) return;
    state.textEdit = { ...state.textEdit, annotation: { ...state.textEdit.annotation, text } };
    // Grow the field right away, before the browser scrolls its text out of place.
    placeTextField();
    requestRender();
  },
  () => finishTextEdit(),
);

/** Keeps the typing field over the label being edited (called on every render). */
export function placeTextField() {
  if (state.textEdit) textField.place(labelTools.textFieldPlacement(state.textEdit.annotation, state.viewport));
}

export function beginTextEdit(edit: labelTools.TextEdit) {
  if (state.readOnly) return;
  if (state.draft) commitEdit(state.draft);
  state.textEdit = edit;
  state.selectedIds = [edit.annotation.id];
  placeTextField();
  textField.open(edit.annotation.text);
  updateControls();
  requestRender();
}

/** Ends typing: saves the text as one undo step, or removes the label if it is empty. */
export function finishTextEdit() {
  if (!state.textEdit) return;
  const edit = state.textEdit;
  state.textEdit = null;
  textField.close();
  const next = labelTools.applyTextEdit(state.history.present, edit);
  commitEdit(next);
  select(findAnnotation(next, edit.annotation.id) ? [edit.annotation.id] : []);
}

/** What the text, callout, or step tool does when the button is released. */
export function placeLabel(template: labelTools.LabelTemplate, start: Point, end: Point, dragged: boolean) {
  const action = labelTools.placeLabel(state.history.present, template, start, end, dragged, toImageDistance(CLICK_TOLERANCE));
  if (action.kind === 'edit') beginTextEdit(action.edit);
  else {
    commitEdit(addAnnotation(state.history.present, action.annotation));
    select([action.annotation.id]);
  }
}

/** Double-clicking a text box or callout with Select edits its text. */
export function editTextAt(point: Point) {
  if (state.readOnly || state.tool !== 'select' || state.textEdit || !state.image) return;
  const edit = labelTools.textEditAt(state.history.present, point, toImageDistance(CLICK_TOLERANCE));
  if (edit) beginTextEdit(edit);
}
