// Undo and redo as a list of immutable snapshots.
//
// Every edit produces a new document (see the operations in model.ts), so undo only
// has to step back to the previous snapshot. Unchanged annotations are shared between
// snapshots, so keeping many of them is cheap.
//
// Continuous gestures (dragging a shape, picking a colour) are shown as a draft by the
// editor and committed once when the gesture ends, so one gesture is one undo step.

export interface History<T> {
  /** Older states, oldest first. */
  readonly past: readonly T[];
  readonly present: T;
  /** States that were undone, the next redo first. */
  readonly future: readonly T[];
}

/** How many undo steps are kept. */
export const HISTORY_LIMIT = 200;

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** Records a new state. A new edit after undo discards the redo states. */
export function commit<T>(history: History<T>, next: T): History<T> {
  if (Object.is(next, history.present)) return history;
  const past = [...history.past, history.present];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, present: next, future: [] };
}

/** Replaces the present without a new undo step, for a change that continues the last one
 * (the repeats of an arrow key being held down). */
export function amend<T>(history: History<T>, next: T): History<T> {
  return { ...history, present: next, future: [] };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  if (!canUndo(history)) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  if (!canRedo(history)) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
