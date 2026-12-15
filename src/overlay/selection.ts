// Pure geometry for the capture overlay's selection.
//
// Everything here is in physical desktop pixels: the primary monitor's top-left pixel is
// 0,0 and a monitor to its left has negative x. One selection can cover several
// monitors, so every overlay uses these same coordinates and only converts to its own
// monitor's position when drawing.

/** A rectangle in physical desktop pixels. */
export interface DesktopRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopPoint {
  x: number;
  y: number;
}

/** Inclusive pixel bounds: a 1×1 selection has left === right. */
export interface Selection {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function rectContains(r: DesktopRect, p: DesktopPoint): boolean {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
}

/** The pixel of `r` closest to `p`. */
export function clampToRect(p: DesktopPoint, r: DesktopRect): DesktopPoint {
  return { x: clamp(p.x, r.x, r.x + r.width - 1), y: clamp(p.y, r.y, r.y + r.height - 1) };
}

/**
 * The desktop pixel under a mouse position in the page of the overlay covering `monitor`.
 *
 * During a drag the browser keeps sending positions after the pointer has left the page
 * (below 0 or beyond the page size), still in this page's CSS pixels. Scaling them with
 * this monitor's own factor therefore also works on a monitor with another scaling.
 */
export function desktopPixelAt(
  clientX: number,
  clientY: number,
  monitor: DesktopRect,
  physicalPerCssPixel: number,
): DesktopPoint {
  // The position is a whole physical pixel divided by the scale; the small margin keeps
  // rounding errors (such as 2 / 1.5 * 1.5) from landing on the pixel before it.
  const toPixel = (value: number) => Math.floor(value * physicalPerCssPixel + 0.01);
  return { x: monitor.x + toPixel(clientX), y: monitor.y + toPixel(clientY) };
}

export function selectionBetween(a: DesktopPoint, b: DesktopPoint): Selection {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

export function selectionFromRect(r: DesktopRect): Selection {
  return { left: r.x, top: r.y, right: r.x + r.width - 1, bottom: r.y + r.height - 1 };
}

export function rectFromSelection(s: Selection): DesktopRect {
  return { x: s.left, y: s.top, width: s.right - s.left + 1, height: s.bottom - s.top + 1 };
}

export function selectionContains(s: Selection, p: DesktopPoint): boolean {
  return rectContains(rectFromSelection(s), p);
}

/** The part of `s` inside `bounds`, or `null` when they don't overlap. */
export function clipSelection(s: Selection, bounds: DesktopRect): Selection | null {
  const b = selectionFromRect(bounds);
  const clipped = {
    left: Math.max(s.left, b.left),
    top: Math.max(s.top, b.top),
    right: Math.min(s.right, b.right),
    bottom: Math.min(s.bottom, b.bottom),
  };
  return clipped.left <= clipped.right && clipped.top <= clipped.bottom ? clipped : null;
}

/** Moves the edges named by `handle` to `p`, staying inside `bounds` and at least 1×1. */
export function resized(s: Selection, handle: Handle, p: DesktopPoint, bounds: DesktopRect): Selection {
  const { x, y } = clampToRect(p, bounds);
  const next = { ...s };
  if (handle.includes('w')) next.left = Math.min(x, s.right);
  if (handle.includes('e')) next.right = Math.max(x, s.left);
  if (handle.includes('n')) next.top = Math.min(y, s.bottom);
  if (handle.includes('s')) next.bottom = Math.max(y, s.top);
  return next;
}

/** Shifts `s` by `dx`, `dy`, keeping its size and stopping at the edges of `bounds`. */
export function moved(s: Selection, dx: number, dy: number, bounds: DesktopRect): Selection {
  const { width, height } = rectFromSelection(s);
  const left = clamp(s.left + dx, bounds.x, bounds.x + bounds.width - width);
  const top = clamp(s.top + dy, bounds.y, bounds.y + bounds.height - height);
  return { left, top, right: left + width - 1, bottom: top + height - 1 };
}

/** Handle centres in desktop pixels. They sit on the outer edges, so `right + 1`. */
export function handlePositions(s: Selection): Record<Handle, DesktopPoint> {
  const { left, top } = s;
  const right = s.right + 1;
  const bottom = s.bottom + 1;
  const middleX = (left + right) / 2;
  const middleY = (top + bottom) / 2;
  return {
    nw: { x: left, y: top },
    n: { x: middleX, y: top },
    ne: { x: right, y: top },
    e: { x: right, y: middleY },
    se: { x: right, y: bottom },
    s: { x: middleX, y: bottom },
    sw: { x: left, y: bottom },
    w: { x: left, y: middleY },
  };
}

/** The handle within `reach` pixels of `p`, if any. */
export function handleAt(s: Selection, p: DesktopPoint, reach: number): Handle | null {
  for (const [handle, centre] of Object.entries(handlePositions(s)) as [Handle, DesktopPoint][]) {
    if (Math.abs(p.x - centre.x) <= reach && Math.abs(p.y - centre.y) <= reach) return handle;
  }
  return null;
}
