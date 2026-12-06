// Committing edits, undo and redo, selection, and saving edits.json.
import { invoke } from '@tauri-apps/api/core';
import { AutoSaver } from './autosave.ts';
import { showSaveState } from './dom.ts';
import { canRedo, canUndo, commit, redo, undo } from './history.ts';
import { type EditsDocument, type EditsFile, findAnnotation, removeAnnotation, serializeEdits } from './model.ts';
import { appliedCrop, state } from './state.ts';
import { updateControls } from './toolbar.ts';
import { refitIfFitting, requestRender } from './view.ts';

const SAVE_DELAY_MS = 500;

/** Saves edits.json shortly after each change; lifecycle.ts flushes it on close. */
export const saver = new AutoSaver<EditsFile>({
  delay: SAVE_DELAY_MS,
  save: (edits) => invoke('save_edits', { id: state.captureId, edits }),
  onStateChange: showSaveState,
});

/** Records a finished edit as one undo step and saves it. */
export function commitEdit(next: EditsDocument) {
  state.draft = null;
  // A click without dragging, or re-picking the same colour, is not an edit.
  if (JSON.stringify(next) === JSON.stringify(state.history.present)) {
    requestRender();
    return;
  }
  state.history = commit(state.history, next);
  documentChanged();
}

/** Called whenever the committed document changes (edit, undo, or redo). */
function documentChanged() {
  if (state.selectedId !== null && !findAnnotation(state.history.present, state.selectedId)) state.selectedId = null;
  // Undo and redo can change the crop while the Crop tool is open; show the new one.
  if (state.tool === 'crop' && !state.gesture) state.cropEdit = appliedCrop();
  refitIfFitting();
  if (!state.readOnly) saver.schedule(serializeEdits(state.history.present));
  updateControls();
  requestRender();
}

export function undoEdit() {
  if (state.gesture || !canUndo(state.history)) return;
  state.draft = null;
  state.history = undo(state.history);
  documentChanged();
}

export function redoEdit() {
  if (state.gesture || !canRedo(state.history)) return;
  state.draft = null;
  state.history = redo(state.history);
  documentChanged();
}

export function deleteSelected() {
  if (state.gesture || state.readOnly || state.selectedId === null) return;
  const id = state.selectedId;
  state.selectedId = null;
  commitEdit(removeAnnotation(state.history.present, id));
}

export function select(id: string | null) {
  state.selectedId = id;
  updateControls();
  requestRender();
}
