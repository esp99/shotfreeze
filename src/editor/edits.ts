// Committing edits, undo and redo, selection, and saving edits.json.
import { invoke } from '@tauri-apps/api/core';
import { AutoSaver } from './autosave.ts';
import { showSaveState } from './dom.ts';
import { amend, canRedo, canUndo, commit, redo, undo } from './history.ts';
import { type EditsDocument, type EditsFile, findAnnotation, serializeEdits } from './model.ts';
import { moveAnnotations, removeAnnotations } from './selection.ts';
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
  state.selectedIds = state.selectedIds.filter((id) => findAnnotation(state.history.present, id));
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
  if (state.gesture || state.readOnly || state.selectedIds.length === 0) return;
  const ids = state.selectedIds;
  state.selectedIds = [];
  commitEdit(removeAnnotations(state.history.present, ids));
}

/** The document the last nudge made, to recognise that nothing else changed since. */
let lastNudge: EditsDocument | null = null;

/**
 * Moves the selected annotations by whole image pixels (the arrow keys). Each key press
 * is one undo step; `repeat` is true for the extra key events Windows sends while the key
 * is held down, which extend that step instead of adding one each. Returns whether there
 * was anything to move.
 */
export function nudgeSelected(dx: number, dy: number, repeat: boolean): boolean {
  if (state.gesture || state.readOnly || state.selectedIds.length === 0) return false;
  // A colour still being previewed becomes an edit of its own first.
  if (state.draft) commitEdit(state.draft);
  const next = moveAnnotations(state.history.present, state.selectedIds, dx, dy);
  if (repeat && lastNudge === state.history.present) {
    state.history = amend(state.history, next);
    documentChanged();
  } else {
    commitEdit(next);
  }
  lastNudge = next;
  return true;
}

/** Makes these annotations the selection; an empty list selects nothing. */
export function select(ids: readonly string[]) {
  state.selectedIds = ids;
  updateControls();
  requestRender();
}
