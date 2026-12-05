// Pixel processing for the blur and pixelate tools (TASK-13). Pure functions on plain
// pixel buffers, so they run under `npm test` without a browser. render.ts feeds them
// the original's pixels under an annotation and draws the result.
//
// Privacy rule: the output must not let anyone recover the original pixels. Both tools
// therefore start by replacing every block of at least `blockSize` x `blockSize` pixels
// with its average colour (`blockAverages`). Averaging throws information away for good (many
// different blocks have the same average), and every later step works only on those
// averages, so no single original pixel value reaches the output. A plain blur filter
// on the full-resolution pixels would not give that guarantee: it can be partly undone
// (deconvolution), especially on text.
//
// Edges: blocks and the blur only ever read pixels inside the box, clamping at its
// border instead of fading to transparent or reaching outside. Every output pixel is
// fully opaque, so nothing of the original shows through anywhere in the box.

/** Same shape as the browser's ImageData: RGBA bytes, row by row, 4 bytes per pixel. */
export interface PixelBuffer {
  width: number;
  height: number;
  /** Backed by a plain ArrayBuffer, as ImageData requires. */
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** Pixelate: size of each square, in image pixels. */
export const PIXELATE_BLOCK_SIZE = 12;
/** Blur: the image is first reduced to averages of blocks this size... */
export const BLUR_BLOCK_SIZE = 6;
/** ...then box-blurred on that coarse grid with this radius (in blocks)... */
export const BLUR_RADIUS = 2;
/** ...this many times. Three box blurs in a row look like a smooth Gaussian blur. */
export const BLUR_PASSES = 3;

export function createPixelBuffer(width: number, height: number): PixelBuffer {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/**
 * Splits `length` pixels into blocks of at least `size` pixels and returns the block
 * edges: block `i` spans pixels `edges[i]` up to (not including) `edges[i + 1]`.
 *
 * The length is shared out evenly instead of leaving a remainder at the end, so no
 * block is a thin sliver: with a fixed grid, a box 37 pixels wide and blocks of 12 would
 * end in a block one pixel wide, whose "average" is just the original pixels. Here
 * every block is at least `size` pixels (or the whole length, if that is shorter) and
 * less than twice `size`.
 */
export function blockEdges(length: number, size: number): number[] {
  const count = Math.max(1, Math.floor(length / Math.max(1, size)));
  return Array.from({ length: count + 1 }, (_, index) => Math.floor((index * length) / count));
}

/** For each pixel position along an axis, the index of the block it belongs to. */
function blockIndexes(edges: readonly number[]): Int32Array {
  const indexes = new Int32Array(edges[edges.length - 1]);
  for (let block = 0; block + 1 < edges.length; block++) indexes.fill(block, edges[block], edges[block + 1]);
  return indexes;
}

/** Averages each block (see `blockEdges`). Returns one opaque pixel per block. */
export function blockAverages(source: PixelBuffer, blockSize: number): PixelBuffer {
  const columnEdges = blockEdges(source.width, blockSize);
  const rowEdges = blockEdges(source.height, blockSize);
  const columns = columnEdges.length - 1;
  const rows = rowEdges.length - 1;
  const result = createPixelBuffer(columns, rows);
  for (let row = 0; row < rows; row++) {
    const top = rowEdges[row];
    const bottom = rowEdges[row + 1];
    for (let column = 0; column < columns; column++) {
      const left = columnEdges[column];
      const right = columnEdges[column + 1];
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let y = top; y < bottom; y++) {
        let index = (y * source.width + left) * 4;
        for (let x = left; x < right; x++, index += 4) {
          red += source.data[index];
          green += source.data[index + 1];
          blue += source.data[index + 2];
        }
      }
      const count = (right - left) * (bottom - top);
      const out = (row * columns + column) * 4;
      result.data[out] = Math.round(red / count);
      result.data[out + 1] = Math.round(green / count);
      result.data[out + 2] = Math.round(blue / count);
      result.data[out + 3] = 255;
    }
  }
  return result;
}

/** Pixelates: every pixel takes the average colour of its block. */
export function pixelate(source: PixelBuffer, blockSize: number = PIXELATE_BLOCK_SIZE): PixelBuffer {
  const blocks = blockAverages(source, blockSize);
  const columnOf = blockIndexes(blockEdges(source.width, blockSize));
  const rowOf = blockIndexes(blockEdges(source.height, blockSize));
  const result = createPixelBuffer(source.width, source.height);
  // Views that read and write a whole RGBA pixel as one 32-bit number: four times fewer
  // steps than copying the bytes one by one. They share memory with the byte arrays.
  const blockPixels = new Uint32Array(blocks.data.buffer);
  const resultPixels = new Uint32Array(result.data.buffer);
  for (let y = 0; y < source.height; y++) {
    const blockRow = rowOf[y] * blocks.width;
    const outRow = y * source.width;
    for (let x = 0; x < source.width; x++) resultPixels[outRow + x] = blockPixels[blockRow + columnOf[x]];
  }
  return result;
}

/**
 * One horizontal or vertical box-blur pass with radius `radius`: each pixel becomes the
 * mean of the `2 * radius + 1` pixels around it along that axis. Positions past the
 * edge repeat the edge pixel (clamping), so the border keeps full weight and colour.
 */
function boxBlurPass(source: PixelBuffer, radius: number, horizontal: boolean): PixelBuffer {
  const { width, height } = source;
  const result = createPixelBuffer(width, height);
  const length = horizontal ? width : height;
  const lines = horizontal ? height : width;
  // Byte distance between neighbours along the blur axis, and between lines.
  const step = horizontal ? 4 : width * 4;
  const lineStep = horizontal ? width * 4 : 4;
  const windowSize = 2 * radius + 1;
  const last = length - 1;
  const input = source.data;
  const output = result.data;
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    for (let channel = 0; channel < 3; channel++) {
      const base = start + channel;
      // Running sum over the window, slid one position at a time.
      let sum = 0;
      for (let offset = -radius; offset <= radius; offset++) sum += input[base + Math.min(last, Math.max(0, offset)) * step];
      for (let position = 0; position < length; position++) {
        output[base + position * step] = sum / windowSize; // the clamped array rounds
        sum += input[base + Math.min(last, position + radius + 1) * step];
        sum -= input[base + Math.max(0, position - radius) * step];
      }
    }
    for (let position = 0; position < length; position++) output[start + position * step + 3] = 255;
  }
  return result;
}

/** Repeated horizontal and vertical box blurs, clamped at the edges. */
export function boxBlur(source: PixelBuffer, radius: number, passes: number): PixelBuffer {
  let result = source;
  const reach = Math.max(0, Math.floor(radius));
  for (let pass = 0; pass < passes; pass++) {
    result = boxBlurPass(boxBlurPass(result, reach, true), reach, false);
  }
  return result;
}

/**
 * How each pixel along an axis blends two neighbouring blocks for a smooth upscale:
 * the blocks whose centres lie either side of the pixel's centre, and how far it is
 * from the first (0) to the second (1). Before the first or after the last centre the
 * edge block is used alone.
 */
function interpolationAxis(edges: readonly number[]) {
  const length = edges[edges.length - 1];
  const centers = edges.slice(0, -1).map((edge, index) => (edge + edges[index + 1]) / 2);
  const first = new Int32Array(length);
  const second = new Int32Array(length);
  const fraction = new Float64Array(length);
  let block = 0;
  for (let position = 0; position < length; position++) {
    const center = position + 0.5;
    while (block + 1 < centers.length && centers[block + 1] <= center) block++;
    first[position] = block;
    if (center <= centers[block] || block + 1 >= centers.length) {
      second[position] = block;
      fraction[position] = 0;
    } else {
      second[position] = block + 1;
      fraction[position] = (center - centers[block]) / (centers[block + 1] - centers[block]);
    }
  }
  return { first, second, fraction };
}

/**
 * Stretches a grid of block colours (laid out by `blockEdges`) back to `width` x
 * `height`, blending linearly between block centres so the blur shows no squares.
 */
export function upscaleBilinear(blocks: PixelBuffer, blockSize: number, width: number, height: number): PixelBuffer {
  const result = createPixelBuffer(width, height);
  const horizontal = interpolationAxis(blockEdges(width, blockSize));
  const vertical = interpolationAxis(blockEdges(height, blockSize));
  // Bilinear interpolation done in two steps (it is separable): first stretch every row
  // of blocks to the full width, then blend those rows vertically.
  const stretchedRows = new Float32Array(blocks.height * width * 3);
  for (let row = 0; row < blocks.height; row++) {
    for (let x = 0; x < width; x++) {
      const fx = horizontal.fraction[x];
      const left = (row * blocks.width + horizontal.first[x]) * 4;
      const right = (row * blocks.width + horizontal.second[x]) * 4;
      const out = (row * width + x) * 3;
      for (let channel = 0; channel < 3; channel++) {
        stretchedRows[out + channel] = blocks.data[left + channel] * (1 - fx) + blocks.data[right + channel] * fx;
      }
    }
  }
  const output = result.data;
  for (let y = 0; y < height; y++) {
    const fy = vertical.fraction[y];
    const upper = vertical.first[y] * width * 3;
    const lower = vertical.second[y] * width * 3;
    let out = y * width * 4;
    for (let x = 0; x < width * 3; x += 3, out += 4) {
      // Assigning to the clamped byte array rounds to the nearest whole value.
      output[out] = stretchedRows[upper + x] * (1 - fy) + stretchedRows[lower + x] * fy;
      output[out + 1] = stretchedRows[upper + x + 1] * (1 - fy) + stretchedRows[lower + x + 1] * fy;
      output[out + 2] = stretchedRows[upper + x + 2] * (1 - fy) + stretchedRows[lower + x + 2] * fy;
      output[out + 3] = 255;
    }
  }
  return result;
}

/** Blurs strongly: block averages, then a box blur on the block grid, then a smooth upscale. */
export function blur(
  source: PixelBuffer,
  blockSize: number = BLUR_BLOCK_SIZE,
  radius: number = BLUR_RADIUS,
  passes: number = BLUR_PASSES,
): PixelBuffer {
  const blurred = boxBlur(blockAverages(source, blockSize), radius, passes);
  return upscaleBilinear(blurred, blockSize, source.width, source.height);
}

/** Whole-pixel area of the image an annotation box covers: rounded outwards so the
 * box's fractional edges are fully covered, then clipped to the image. */
export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function coveredPixels(
  box: { x: number; y: number; width: number; height: number },
  imageWidth: number,
  imageHeight: number,
): PixelRect {
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width));
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height));
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
