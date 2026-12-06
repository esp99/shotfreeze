import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILT_IN_QUICK_STYLES,
  MAX_SAVED_QUICK_STYLES,
  addQuickStyle,
  applyQuickStyle,
  previewAnnotation,
  removeQuickStyle,
  sanitizeQuickStyles,
} from './quick-styles.ts';

const marker = BUILT_IN_QUICK_STYLES.find((quick) => quick.name === 'Marker')!.style;
const redOutline = BUILT_IN_QUICK_STYLES.find((quick) => quick.name === 'Red outline')!.style;

test('a quick style replaces outline and fill, and only what the kind uses', () => {
  const filled = { color: '#000000', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 1 };
  assert.deepEqual(applyQuickStyle('rectangle', filled, marker), { color: '#ffc53d', strokeWidth: 0, fillColor: '#ffc53d', fillOpacity: 0.45 });
  // A look without a fill removes the fill.
  assert.deepEqual(applyQuickStyle('rectangle', filled, redOutline), { color: '#e5484d', strokeWidth: 4 });
});

test('arrows keep their width when the look has no outline, and their heads when it names none', () => {
  const arrow = { color: '#000000', strokeWidth: 6, arrowHeads: 'both' as const };
  assert.deepEqual(applyQuickStyle('arrow', arrow, marker), { color: '#ffc53d', strokeWidth: 6, arrowHeads: 'both' });
  assert.equal(applyQuickStyle('arrow', arrow, redOutline).arrowHeads, 'end');
});

test('labels get a text colour', () => {
  const callout = { color: '#000000', strokeWidth: 0, fillColor: '#ffffff', fillOpacity: 1, textColor: '#000000' };
  const dark = BUILT_IN_QUICK_STYLES.find((quick) => quick.name === 'Dark label')!.style;
  assert.equal(applyQuickStyle('callout', callout, dark).textColor, '#ffffff');
  assert.equal(applyQuickStyle('callout', callout, { color: '#ff0000', strokeWidth: 2 }).textColor, '#000000');
});

test('saved quick styles are named, capped, removable, and read back safely', () => {
  let saved = addQuickStyle([], { color: '#123456', strokeWidth: 3, fill: true });
  saved = addQuickStyle(saved, { color: '#654321', strokeWidth: 1 });
  assert.deepEqual(saved.map((quick) => quick.name), ['Saved 1', 'Saved 2']);
  assert.equal(saved[0].style.fill, undefined);
  assert.deepEqual(removeQuickStyle(saved, 0).map((quick) => quick.name), ['Saved 2']);
  assert.deepEqual(addQuickStyle(removeQuickStyle(saved, 0), redOutline).map((quick) => quick.name), ['Saved 2', 'Saved 3']);
  const read = sanitizeQuickStyles([{ name: 'Mine', style: { color: '#ABCDEF', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 0.5 } }, { style: { color: 'red' } }, 'junk', null]);
  assert.deepEqual(read, [{ name: 'Mine', style: { color: '#abcdef', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 0.5 } }]);
  assert.deepEqual(sanitizeQuickStyles(undefined), []);
  let many: ReturnType<typeof addQuickStyle> = [];
  for (let i = 0; i < MAX_SAVED_QUICK_STYLES + 3; i++) many = addQuickStyle(many, redOutline);
  assert.equal(many.length, MAX_SAVED_QUICK_STYLES);
});

test('previews are samples of the right kind with thin enough outlines', () => {
  for (const kind of ['rectangle', 'ellipse', 'arrow', 'line', 'highlight', 'text', 'callout', 'step']) {
    const sample = previewAnnotation(kind, { color: '#000000', strokeWidth: 40 });
    assert.equal(sample.kind, kind);
    assert.equal(sample.style.strokeWidth, 10);
  }
});
