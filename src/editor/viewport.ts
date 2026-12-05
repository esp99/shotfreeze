// Zoom and pan math. Pure functions, no DOM.
//
// The viewport maps image pixels to CSS pixels of the canvas element:
//   screen = image * scale + offset
// `scale` is CSS pixels per image pixel. On a display scaled to 150%, one CSS pixel is
// 1.5 device pixels, so "100%" (one image pixel per device pixel) is scale = 1 / 1.5.

import type { Box, Point } from './model.ts';

export interface Viewport {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Zoom limits, as image pixels per device pixel (1 = 100%). */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;
/** Steps used by the zoom buttons and keys. */
export const ZOOM_STEPS = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];

export function imageToScreen(viewport: Viewport, point: Point): Point {
  return { x: point.x * viewport.scale + viewport.offsetX, y: point.y * viewport.scale + viewport.offsetY };
}

export function screenToImage(viewport: Viewport, point: Point): Point {
  return { x: (point.x - viewport.offsetX) / viewport.scale, y: (point.y - viewport.offsetY) / viewport.scale };
}

/** Zoom as shown to the user: 1 means one image pixel per device pixel. */
export function zoomLevel(viewport: Viewport, devicePixelRatio: number): number {
  return viewport.scale * devicePixelRatio;
}

/**
 * Centres the image in the view, shrunk to fit with `margin` CSS pixels around it.
 * Small images are not enlarged past 100%, so they stay crisp.
 */
export function fitViewport(image: Size, view: Size, devicePixelRatio: number, margin = 16): Viewport {
  const availableWidth = Math.max(1, view.width - 2 * margin);
  const availableHeight = Math.max(1, view.height - 2 * margin);
  const actualSize = 1 / devicePixelRatio;
  const scale = Math.min(actualSize, availableWidth / image.width, availableHeight / image.height);
  return centred(image, view, scale);
}

/** The image centred in the view at a given zoom level (1 = 100%). */
export function viewportAtZoom(image: Size, view: Size, devicePixelRatio: number, zoom: number): Viewport {
  return centred(image, view, clampZoom(zoom) / devicePixelRatio);
}

function centred(image: Size, view: Size, scale: number): Viewport {
  return {
    scale,
    offsetX: Math.round((view.width - image.width * scale) / 2),
    offsetY: Math.round((view.height - image.height * scale) / 2),
  };
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Changes the zoom while keeping the image point under `anchor` (a screen point, e.g.
 * the mouse) in the same place on screen.
 */
export function zoomAt(viewport: Viewport, devicePixelRatio: number, zoom: number, anchor: Point): Viewport {
  const scale = clampZoom(zoom) / devicePixelRatio;
  const imagePoint = screenToImage(viewport, anchor);
  return { scale, offsetX: anchor.x - imagePoint.x * scale, offsetY: anchor.y - imagePoint.y * scale };
}

/** The next zoom step in or out from the current level. */
export function steppedZoom(current: number, direction: 1 | -1): number {
  const epsilon = 1e-6;
  if (direction > 0) return ZOOM_STEPS.find((step) => step > current + epsilon) ?? MAX_ZOOM;
  for (let index = ZOOM_STEPS.length - 1; index >= 0; index--) {
    if (ZOOM_STEPS[index] < current - epsilon) return ZOOM_STEPS[index];
  }
  return MIN_ZOOM;
}

export function panBy(viewport: Viewport, dx: number, dy: number): Viewport {
  return { ...viewport, offsetX: viewport.offsetX + dx, offsetY: viewport.offsetY + dy };
}

/**
 * Like `fitViewport`, but fits one rectangle of the image (in image pixels), e.g. the
 * cropped area, and centres it in the view. The rest of the image lies outside it.
 */
export function fitViewportToRegion(region: Box, view: Size, devicePixelRatio: number, margin = 16): Viewport {
  const fitted = fitViewport(region, view, devicePixelRatio, margin);
  return shiftToRegion(fitted, region);
}

/** Like `viewportAtZoom`, but centres a rectangle of the image instead of the whole image. */
export function viewportAtZoomOnRegion(region: Box, view: Size, devicePixelRatio: number, zoom: number): Viewport {
  return shiftToRegion(viewportAtZoom(region, view, devicePixelRatio, zoom), region);
}

/** A viewport computed for an image of the region's size, moved so the region's
 * top-left corner (rather than the image's) lands where that image's corner would. */
function shiftToRegion(viewport: Viewport, region: Box): Viewport {
  return {
    scale: viewport.scale,
    offsetX: Math.round(viewport.offsetX - region.x * viewport.scale),
    offsetY: Math.round(viewport.offsetY - region.y * viewport.scale),
  };
}
