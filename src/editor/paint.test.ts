import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Annotation, parseEdits } from './model.ts';
import { paintOf } from './paint.ts';

const box = { x: 0, y: 0, width: 10, height: 10 };

test('a rectangle can have a red outline over a see-through yellow fill', () => {
  const rectangle: Annotation = {
    id: 'r',
    kind: 'rectangle',
    ...box,
    style: { color: '#e5484d', strokeWidth: 4, fillColor: '#ffc53d', fillOpacity: 0.25 },
  };
  assert.deepEqual(paintOf(rectangle), {
    outline: { color: '#e5484d', width: 4 },
    fill: { color: '#ffc53d', opacity: 0.25 },
    textColor: '#e5484d',
    heads: { start: false, end: false },
  });
});

test('width 0 means no outline; no fill colour means no fill', () => {
  const ellipse: Annotation = { id: 'e', kind: 'ellipse', ...box, style: { color: '#000000', strokeWidth: 0, fillColor: '#00ff00' } };
  assert.equal(paintOf(ellipse).outline, null);
  assert.deepEqual(paintOf(ellipse).fill, { color: '#00ff00', opacity: 1 });
  const hollow: Annotation = { ...ellipse, style: { color: '#000000', strokeWidth: 3 } };
  assert.equal(paintOf(hollow).fill, null);
});

test('arrow heads at the end, both ends, or none', () => {
  const arrow = (arrowHeads?: 'end' | 'both' | 'none'): Annotation => ({
    id: 'a',
    kind: 'arrow',
    start: { x: 0, y: 0 },
    end: { x: 50, y: 0 },
    style: { color: '#ff0000', strokeWidth: 4, ...(arrowHeads ? { arrowHeads } : {}) },
  });
  assert.deepEqual(paintOf(arrow()).heads, { start: false, end: true });
  assert.deepEqual(paintOf(arrow('end')).heads, { start: false, end: true });
  assert.deepEqual(paintOf(arrow('both')).heads, { start: true, end: true });
  assert.deepEqual(paintOf(arrow('none')).heads, { start: false, end: false });
  // Lines never get heads, and arrows never get a fill.
  assert.deepEqual(paintOf({ ...arrow('both'), kind: 'line' } as Annotation).heads, { start: false, end: false });
  assert.equal(paintOf({ ...arrow(), style: { color: '#ff0000', strokeWidth: 4, fillColor: '#ffffff' } }).fill, null);
});

test('labels use their own text colour', () => {
  const callout: Annotation = {
    id: 'c',
    kind: 'callout',
    x: 0,
    y: 0,
    text: 'Hi',
    fontSize: 20,
    tail: { x: 50, y: 50 },
    style: { color: '#1c2024', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 0.8, textColor: '#e5484d' },
  };
  assert.deepEqual(paintOf(callout), {
    outline: { color: '#1c2024', width: 2 },
    fill: { color: '#ffffff', opacity: 0.8 },
    textColor: '#e5484d',
    heads: { start: false, end: false },
  });
});

test('an edits.json from before TASK-32 paints as it used to', () => {
  const style = { color: '#ffd400', strokeWidth: 4 };
  const parsed = parseEdits({
    version: 1,
    annotations: [
      { id: 'r', kind: 'rectangle', ...box, style: { ...style, fill: true } },
      { id: 'a', kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, style },
      { id: 't', kind: 'text', x: 0, y: 0, text: 'Hi', fontSize: 20, style },
      { id: 'c', kind: 'callout', x: 0, y: 0, text: 'Hi', fontSize: 20, tail: { x: 50, y: 50 }, style },
      { id: 's', kind: 'step', x: 0, y: 0, fontSize: 50, style },
    ],
  });
  assert.ok(parsed.ok);
  const [rectangle, arrow, text, callout, step] = parsed.document.annotations.map(paintOf);
  // A filled rectangle: solid fill in the outline colour, under the outline.
  assert.deepEqual(rectangle.fill, { color: '#ffd400', opacity: 1 });
  assert.deepEqual(rectangle.outline, { color: '#ffd400', width: 4 });
  assert.deepEqual(arrow.heads, { start: false, end: true });
  // Text: just the letters in the colour.
  assert.deepEqual([text.outline, text.fill, text.textColor], [null, null, '#ffd400']);
  // Callout: a solid bubble, no outline, black text on yellow.
  assert.deepEqual([callout.outline, callout.fill, callout.textColor], [null, { color: '#ffd400', opacity: 1 }, '#000000']);
  // Step: solid circle, a white ring 8% of the font size wide, readable number.
  assert.deepEqual([step.outline, step.fill, step.textColor], [{ color: '#ffffff', width: 4 }, { color: '#ffd400', opacity: 1 }, '#000000']);
});
