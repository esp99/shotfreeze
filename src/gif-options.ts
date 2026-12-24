// The frame rates and widths offered for a GIF. Pure logic, with tests.

/** Pictures per second. Each divides the 30 of a recording, so the pictures are evenly spread. */
export const FRAME_RATES = [5, 10, 15];
/** The largest width in pixels. 0 keeps the width of the recording. */
export const WIDTHS = [480, 640, 800, 1200, 0];

export interface GifChoice {
  framesPerSecond: number;
  maxWidth: number;
}

export const DEFAULT_CHOICE: GifChoice = { framesPerSecond: 10, maxWidth: 800 };

/** The choice remembered from the last export. Anything that is not offered becomes the default. */
export function readChoice(stored: string | null): GifChoice {
  let saved: Partial<GifChoice> | null = null;
  try {
    saved = JSON.parse(stored ?? 'null') as Partial<GifChoice> | null;
  } catch {
    // Not written by this app; the defaults do.
  }
  const offered = (value: number | undefined, list: number[], otherwise: number) =>
    value !== undefined && list.includes(value) ? value : otherwise;
  return {
    framesPerSecond: offered(saved?.framesPerSecond, FRAME_RATES, DEFAULT_CHOICE.framesPerSecond),
    maxWidth: offered(saved?.maxWidth, WIDTHS, DEFAULT_CHOICE.maxWidth),
  };
}

/** Mirrors `GifOptions` in `recording/gif.rs`. */
export function rustOptions({ framesPerSecond, maxWidth }: GifChoice) {
  return { framesPerSecond, maxWidth: maxWidth === 0 ? null : maxWidth };
}
