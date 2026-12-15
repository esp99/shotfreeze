// Flattens a capture and its annotations into one image, for Copy and Export (TASK-14),
// and, scaled down, for the library thumbnail of an edited capture (TASK-22).
//
// The editor view and the export draw annotations through the same function
// (render.ts), in image pixels. Export simply does it on a canvas the size of the
// original (or of the crop), one canvas pixel per image pixel, which is exactly what the
// editor shows at 100% zoom. Nothing here writes edits.json or original.png: the result
// only exists as a canvas and, after `canvasToPng`, as PNG bytes in memory.

import type { Box, Annotation } from './model.ts';
import { drawAnnotations } from './render.ts';
import type { Size } from './viewport.ts';

/** The part of the original that ends up in the exported image, in whole image pixels. */
export interface ExportArea {
  /** Left edge of the area in the original, in image pixels. */
  x: number;
  /** Top edge of the area in the original, in image pixels. */
  y: number;
  width: number;
  height: number;
}

/**
 * Works out which pixels of the original are exported. Without a crop that is the whole
 * image. A crop is snapped outwards to whole pixels (a crop edge at 10.4 keeps pixel 10)
 * and clamped to the image, so the output never has empty borders. A crop that misses
 * the image entirely, or has no area, falls back to the whole image rather than
 * producing an empty file.
 */
export function exportArea(imageSize: Size, crop?: Box): ExportArea {
  const whole = { x: 0, y: 0, width: imageSize.width, height: imageSize.height };
  if (!crop) return whole;
  // Accept boxes dragged "backwards" (negative width or height).
  const left = Math.min(crop.x, crop.x + crop.width);
  const top = Math.min(crop.y, crop.y + crop.height);
  const right = Math.max(crop.x, crop.x + crop.width);
  const bottom = Math.max(crop.y, crop.y + crop.height);
  const x = Math.max(0, Math.floor(left));
  const y = Math.max(0, Math.floor(top));
  const width = Math.min(imageSize.width, Math.ceil(right)) - x;
  const height = Math.min(imageSize.height, Math.ceil(bottom)) - y;
  if (!(width > 0 && height > 0)) return whole;
  return { x, y, width, height };
}

/** The pixel size of an image of `area` scaled down so its longest side is at most
 * `maxSide`. Smaller images keep their size. Matches `make_thumbnail` in library.rs. */
export function scaledSize(area: Size, maxSide: number): Size {
  const longest = Math.max(area.width, area.height);
  if (longest <= maxSide) return { width: area.width, height: area.height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(area.width * scale)), height: Math.max(1, Math.round(area.height * scale)) };
}

/** An image that can be drawn on a canvas and knows its pixel size (an HTMLImageElement
 * after it has loaded, an ImageBitmap, or another canvas). */
export type ExportSource = CanvasImageSource & { width: number; height: number };

/** Pixel size of a source. For an <img>, `naturalWidth` is the file's real size, while
 * `width` can be a CSS layout size. */
function sourceSize(source: ExportSource): Size {
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  return { width: source.width, height: source.height };
}

/**
 * Draws the original at its native resolution with the annotations on top, cut to
 * `crop` (in image pixels) when given, and returns the new canvas. The original image
 * is only read, never changed. With `maxSide` the result is scaled down so its longest
 * side is at most that many pixels (a thumbnail), drawn the way the editor draws a
 * zoomed-out view.
 */
export function renderEditedImage(
  original: ExportSource,
  annotations: readonly Annotation[],
  crop?: Box,
  maxSide = Infinity,
): HTMLCanvasElement {
  return drawEditedImage(document.createElement('canvas'), original, annotations, crop, maxSide);
}

/** Does the drawing for `renderEditedImage` on a canvas it sizes. Also takes an
 * OffscreenCanvas, which web workers have instead of canvas elements. */
export function drawEditedImage<C extends HTMLCanvasElement | OffscreenCanvas>(
  canvas: C,
  original: ExportSource,
  annotations: readonly Annotation[],
  crop?: Box,
  maxSide = Infinity,
): C {
  const area = exportArea(sourceSize(original), crop);
  const size = scaledSize(area, maxSide);
  const scaled = size.width !== area.width || size.height !== area.height;
  canvas.width = size.width;
  canvas.height = size.height;
  // On the CPU, like the editor canvas (dom.ts), so both draw exactly the same pixels.
  // Both kinds of canvas have the same drawing functions, so render.ts can treat an
  // OffscreenCanvas's context as a page canvas's (`as` only tells TypeScript so).
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not create a canvas to export into');
  // Shift image space so the crop's top-left corner lands on the canvas's (0, 0); the
  // canvas itself clips everything outside the crop.
  context.scale(size.width / area.width, size.height / area.height);
  context.translate(-area.x, -area.y);
  // One canvas pixel per image pixel, so no smoothing is needed for the original unless
  // it is scaled down.
  context.imageSmoothingEnabled = scaled;
  context.imageSmoothingQuality = 'high';
  context.drawImage(original, 0, 0);
  // Annotations may draw with smoothing (e.g. scaled pixel blocks); give them the default.
  context.imageSmoothingEnabled = true;
  // The third argument hands blur and pixelate (TASK-13) the original's pixels.
  drawAnnotations(context, annotations, original);
  return canvas;
}

/** Encodes a canvas as PNG bytes, ready to send to Rust. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // `toBlob` encodes in the background and calls back with the file's contents.
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not encode the image as PNG'));
        return;
      }
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png');
  });
}
