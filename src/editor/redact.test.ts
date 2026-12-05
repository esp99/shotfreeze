import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type PixelBuffer,
  blockAverages,
  blockEdges,
  blur,
  boxBlur,
  coveredPixels,
  createPixelBuffer,
  pixelate,
} from './redact.ts';

/** A buffer filled by `color(x, y)` returning [r, g, b]. */
function makeBuffer(width: number, height: number, color: (x: number, y: number) => number[]): PixelBuffer {
  const buffer = createPixelBuffer(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = color(x, y);
      buffer.data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return buffer;
}

const pixel = (buffer: PixelBuffer, x: number, y: number) =>
  [...buffer.data.subarray((y * buffer.width + x) * 4, (y * buffer.width + x) * 4 + 4)];

/** Every distinct colour in the buffer, as "r,g,b". */
const colors = (buffer: PixelBuffer) => {
  const set = new Set<string>();
  for (let index = 0; index < buffer.data.length; index += 4) {
    set.add(`${buffer.data[index]},${buffer.data[index + 1]},${buffer.data[index + 2]}`);
  }
  return set;
};

// A one-pixel checkerboard of pure black and white: every block average is a grey that
// never occurs in the original, so any original pixel surviving would show up.
const checkerboard = (width: number, height: number) =>
  makeBuffer(width, height, (x, y) => ((x + y) % 2 === 0 ? [0, 0, 0] : [255, 255, 255]));

test('blocks share the length evenly, so no edge block is a sliver', () => {
  assert.deepEqual(blockEdges(24, 12), [0, 12, 24]);
  assert.deepEqual(blockEdges(37, 12), [0, 12, 24, 37]); // not 12, 12, 12, 1
  assert.deepEqual(blockEdges(5, 12), [0, 5]); // shorter than a block: one block
  for (let length = 1; length < 200; length++) {
    const edges = blockEdges(length, 12);
    assert.equal(edges[0], 0);
    assert.equal(edges[edges.length - 1], length);
    for (let index = 1; index < edges.length; index++) {
      const size = edges[index] - edges[index - 1];
      assert.ok(size >= Math.min(length, 12) && size < 24, `block of ${size} in ${length}`);
    }
  }
});

test('block averages average each block', () => {
  const source = makeBuffer(8, 3, (x) => (x < 4 ? [10, 20, 30] : [200, 100, 0]));
  const blocks = blockAverages(source, 4);
  assert.equal(blocks.width, 2);
  assert.equal(blocks.height, 1);
  assert.deepEqual(pixel(blocks, 0, 0), [10, 20, 30, 255]);
  assert.deepEqual(pixel(blocks, 1, 0), [200, 100, 0, 255]);
});

test('pixelate fills each block with its average colour, edges included', () => {
  const source = makeBuffer(12, 12, (x, y) => [x * 20, y * 20, 100]);
  const result = pixelate(source, 4);
  assert.equal(result.width, 12);
  assert.equal(result.height, 12);
  // First block: x and y 0..3, so the average of 0, 20, 40, 60 is 30.
  assert.deepEqual(pixel(result, 0, 0), [30, 30, 100, 255]);
  assert.deepEqual(pixel(result, 3, 3), [30, 30, 100, 255]);
  // Last block at the corner: x and y 8..11, average of 160..220.
  assert.deepEqual(pixel(result, 11, 11), [190, 190, 100, 255]);
  assert.deepEqual(pixel(result, 8, 11), [190, 190, 100, 255]);
});

test('pixelate and blur leave no original colour in the area, including its border', () => {
  // Odd sizes, where a fixed grid would leave one-pixel blocks at the right and bottom.
  const source = checkerboard(37, 23);
  for (const result of [pixelate(source), blur(source), pixelate(source, 2), blur(source, 2, 1, 1), pixelate(source, 5)]) {
    const output = colors(result);
    assert.ok(!output.has('0,0,0'), 'black from the original survived');
    assert.ok(!output.has('255,255,255'), 'white from the original survived');
  }
});

test('every output pixel depends only on block averages, not on single pixels', () => {
  // Swapping two pixels inside one block keeps its average, so the output must not change.
  const source = makeBuffer(24, 18, (x, y) => [(x * 37 + y * 11) % 256, (x * 5 + y * 71) % 256, (x * y) % 256]);
  const swapped = makeBuffer(24, 18, (x, y) => pixel(source, x, y).slice(0, 3));
  const a = pixel(source, 1, 1);
  const b = pixel(source, 4, 3);
  swapped.data.set(b, (1 * 24 + 1) * 4);
  swapped.data.set(a, (3 * 24 + 4) * 4);
  assert.notDeepEqual(source.data, swapped.data);
  assert.deepEqual(pixelate(swapped, 6).data, pixelate(source, 6).data);
  assert.deepEqual(blur(swapped, 6).data, blur(source, 6).data);
});

test('blur spreads a sharp edge over a wide band and keeps a flat area flat', () => {
  const edge = makeBuffer(120, 10, (x) => (x < 60 ? [0, 0, 0] : [255, 255, 255]));
  const result = blur(edge);
  const row = Array.from({ length: 120 }, (_, x) => pixel(result, x, 5)[0]);
  // Values change gradually: no jump between neighbours like the original's 0 -> 255.
  for (let x = 1; x < 120; x++) assert.ok(Math.abs(row[x] - row[x - 1]) < 40, `jump at ${x}`);
  // The transition is wide: well inside both sides, the colour is still mixed.
  assert.ok(row[50] > 0 && row[70] < 255);
  // Far away from the edge it is untouched in colour.
  assert.equal(row[0], 0);
  assert.equal(row[119], 255);

  const flat = blur(makeBuffer(30, 30, () => [12, 34, 56]));
  assert.deepEqual(colors(flat), new Set(['12,34,56']));
});

test('output is fully opaque even where the original is transparent', () => {
  const source = createPixelBuffer(9, 9); // all zero, alpha 0
  for (const result of [pixelate(source, 4), blur(source, 4)]) {
    for (let index = 3; index < result.data.length; index += 4) assert.equal(result.data[index], 255);
  }
});

test('box blur clamps at the edges instead of fading', () => {
  const flat = makeBuffer(5, 5, () => [200, 200, 200]);
  const result = boxBlur(flat, 3, 2);
  assert.deepEqual(colors(result), new Set(['200,200,200']));
});

test('tiny areas still work', () => {
  const one = makeBuffer(1, 1, () => [1, 2, 3]);
  assert.deepEqual(pixel(pixelate(one), 0, 0), [1, 2, 3, 255]);
  assert.deepEqual(pixel(blur(one), 0, 0), [1, 2, 3, 255]);
});

test('covered pixels round outwards and stay inside the image', () => {
  assert.deepEqual(coveredPixels({ x: 10.4, y: 20.6, width: 5.2, height: 3 }, 100, 100), {
    left: 10,
    top: 20,
    width: 6,
    height: 4,
  });
  assert.deepEqual(coveredPixels({ x: -5, y: 90, width: 20, height: 30 }, 100, 100), {
    left: 0,
    top: 90,
    width: 15,
    height: 10,
  });
  const outside = coveredPixels({ x: 150, y: 10, width: 20, height: 20 }, 100, 100);
  assert.equal(outside.width, 0);
});
