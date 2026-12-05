import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_LIMIT, canRedo, canUndo, commit, createHistory, redo, undo } from './history.ts';
import { addAnnotation, emptyDocument, removeAnnotation, replaceAnnotation, restyleAnnotation } from './model.ts';
import type { BoxAnnotation } from './model.ts';
import { moveAnnotation, resizeAnnotation } from './geometry.ts';

test('undo and redo step through every committed state', () => {
  let history = createHistory('a');
  history = commit(history, 'b');
  history = commit(history, 'c');
  assert.ok(canUndo(history) && !canRedo(history));
  history = undo(history);
  assert.equal(history.present, 'b');
  history = undo(history);
  assert.equal(history.present, 'a');
  assert.ok(!canUndo(history));
  assert.equal(undo(history), history);
  history = redo(redo(history));
  assert.equal(history.present, 'c');
  assert.equal(redo(history), history);
});

test('a new edit after undo discards the redo states', () => {
  let history = commit(commit(createHistory(1), 2), 3);
  history = commit(undo(history), 4);
  assert.deepEqual([...history.past, history.present], [1, 2, 4]);
  assert.ok(!canRedo(history));
});

test('committing the same state adds no undo step', () => {
  const history = createHistory('a');
  assert.equal(commit(history, 'a'), history);
});

test('history is capped', () => {
  let history = createHistory(0);
  for (let index = 1; index <= HISTORY_LIMIT + 10; index++) history = commit(history, index);
  assert.equal(history.past.length, HISTORY_LIMIT);
  assert.equal(history.present, HISTORY_LIMIT + 10);
});

test('every kind of edit can be undone back to the start', () => {
  const style = { color: '#ff0000', strokeWidth: 4 };
  const shape: BoxAnnotation = { id: 's', kind: 'rectangle', x: 0, y: 0, width: 10, height: 10, style };
  const start = emptyDocument();
  let history = createHistory(start);
  const steps = [
    (d: typeof start) => addAnnotation(d, shape),
    (d: typeof start) => replaceAnnotation(d, moveAnnotation(d.annotations[0], 5, 5)),
    (d: typeof start) => replaceAnnotation(d, resizeAnnotation(d.annotations[0], 'se', { x: 50, y: 50 })),
    (d: typeof start) => replaceAnnotation(d, restyleAnnotation(d.annotations[0], { color: '#0000ff', strokeWidth: 9 })),
    (d: typeof start) => removeAnnotation(d, 's'),
  ];
  const states = [start];
  for (const step of steps) {
    history = commit(history, step(history.present));
    states.push(history.present);
  }
  for (let index = states.length - 2; index >= 0; index--) {
    history = undo(history);
    assert.deepEqual(history.present, states[index]);
  }
  for (let index = 1; index < states.length; index++) {
    history = redo(history);
    assert.deepEqual(history.present, states[index]);
  }
});
