// Trimming a recording: which frames are kept, and where they are on the timeline.
// Pure logic, with tests. Everything counts in frames, which a recording has 30 of per second.

export const FRAMES_PER_SECOND = 30;

/** The kept frames: from `start` up to but not including `end`. Mirrors `FrameRange` in Rust. */
export interface Trim {
  start: number;
  end: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export function frameCount(seconds: number): number {
  return Math.max(1, Math.round(seconds * FRAMES_PER_SECOND));
}

/** The frame on screen at a time of the video. */
export function frameAt(seconds: number, count: number): number {
  // A tiny bit extra, because 0.1 * 30 is not exactly 3 for a computer.
  return clamp(Math.floor(seconds * FRAMES_PER_SECOND + 1e-6), 0, count - 1);
}

/** The time to seek to for a frame: its middle, so rounding cannot land on a neighbour. */
export function seekTime(frame: number): number {
  return (frame + 0.5) / FRAMES_PER_SECOND;
}

export function everything(count: number): Trim {
  return { start: 0, end: count };
}

/** A stored trim made to fit the recording, or everything if there is none. */
export function fitted(trim: Trim | null, count: number): Trim {
  if (!trim) return everything(count);
  const start = clamp(Math.round(trim.start), 0, count - 1);
  return { start, end: clamp(Math.round(trim.end), start + 1, count) };
}

export function isTrimmed(trim: Trim, count: number): boolean {
  return trim.start > 0 || trim.end < count;
}

/** Makes `frame` the first kept frame. At least one frame stays. */
export function withStart(trim: Trim, frame: number): Trim {
  return { ...trim, start: clamp(frame, 0, trim.end - 1) };
}

/** Makes `frame` the last kept frame. At least one frame stays. */
export function withLast(trim: Trim, frame: number, count: number): Trim {
  return { ...trim, end: clamp(frame + 1, trim.start + 1, count) };
}

/** Where Play begins: at the current frame, or at the start when that is outside or at the end. */
export function playFrom(current: number, trim: Trim): number {
  return current < trim.start || current >= trim.end - 1 ? trim.start : current;
}

/** Where a frame's beginning is on the timeline, from 0 to 1. `count` itself is the right end. */
export function positionOf(frame: number, count: number): number {
  return frame / count;
}

/** The frame under a position on the timeline (0 to 1). */
export function frameAtPosition(position: number, count: number): number {
  return clamp(Math.floor(position * count), 0, count - 1);
}

/** The frame boundary nearest to a position, for dragging a trim handle. */
export function boundaryAtPosition(position: number, count: number): number {
  return clamp(Math.round(position * count), 0, count);
}

/** `1:02.50`: minutes, seconds, and hundredths, fine enough to tell frames apart. */
export function formatFrameTime(frame: number): string {
  const hundredths = Math.floor((frame * 100) / FRAMES_PER_SECOND);
  const two = (value: number) => String(value).padStart(2, '0');
  const seconds = Math.floor(hundredths / 100);
  const minutes = Math.floor(seconds / 60);
  const clock =
    minutes >= 60 ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
  return `${clock}.${two(hundredths % 100)}`;
}
