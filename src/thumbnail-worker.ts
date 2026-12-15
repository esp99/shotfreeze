// Draws the thumbnail of an edited capture (TASK-22), in a web worker: a background
// thread of the library page. Decoding a large original and computing blurs can take a
// moment; here that never holds up the library or an editor window.
//
// It is given the original's URL and the edits, and answers with the PNG's bytes. The
// library page (thumbnails.ts) saves them through Rust, which workers cannot call.
import { drawEditedImage } from './editor/export.ts';
import type { Annotation, Box } from './editor/model.ts';

export interface ThumbnailRequest {
  originalUrl: string;
  annotations: Annotation[];
  crop?: Box;
  maxSide: number;
}

export type ThumbnailAnswer = { png: ArrayBuffer } | { error: string };

self.addEventListener('message', async (event: MessageEvent<ThumbnailRequest>) => {
  const { originalUrl, annotations, crop, maxSide } = event.data;
  let answer: ThumbnailAnswer;
  try {
    const response = await fetch(originalUrl);
    if (!response.ok) throw new Error(`Could not load the original (${response.status})`);
    // An ImageBitmap made from the file's bytes keeps the canvas readable, which blur and
    // pixelate need.
    const original = await createImageBitmap(await response.blob());
    try {
      const canvas = drawEditedImage(new OffscreenCanvas(1, 1), original, annotations, crop, maxSide);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      answer = { png: await blob.arrayBuffer() };
    } finally {
      original.close(); // frees the decoded pixels now rather than whenever
    }
  } catch (error) {
    answer = { error: String(error) };
  }
  // Handing over (`transfer`) the bytes moves them to the page instead of copying them.
  self.postMessage(answer, { transfer: 'png' in answer ? [answer.png] : [] });
});
