// Keeps the library's thumbnails in step with the edits (TASK-22).
//
// Rust announces every save of a capture's edits (`edits-saved`) and lists, on request,
// the edited captures whose thumbnail is out of date (`stale_thumbnails`, which also
// catches edits saved while the app was quitting). For each, this draws the original
// with its edits and crop, scaled down, in a web worker (thumbnail-worker.ts), and saves
// the result through Rust. Edits without annotations or crop get the original's
// thumbnail back. original.png and edits.json are only read.
//
// The editor never waits for any of this: its save is done once edits.json is written.
// Thumbnails are drawn one at a time, a moment after the last save of a capture, so a
// burst of edits leads to one drawing.
import { invoke } from '@tauri-apps/api/core';
import { parseEdits } from './editor/model.ts';
import type { ThumbnailAnswer, ThumbnailRequest } from './thumbnail-worker.ts';

/** Matches `THUMBNAIL_MAX_SIDE` in library.rs. */
const THUMBNAIL_MAX_SIDE = 480;
/** How long after a capture's last save its thumbnail is drawn, in milliseconds. */
const SETTLE_DELAY_MS = 1000;

export interface StaleThumbnail {
  id: string;
  /** Which saved edits to draw (see `edits_revision` in library.rs). */
  revision: string;
}

export class ThumbnailUpdater {
  #protocolUrl: string;
  #onUpdated: (id: string, revision: string) => void;
  /** Captures waiting to be drawn, with the latest revision announced for each. */
  #waiting = new Map<string, string>();
  #timer: number | undefined;
  #running = false;
  #worker: Worker | null = null;

  /** `onUpdated` is called after a capture's thumbnail was saved, to show the new one. */
  constructor(protocolUrl: string, onUpdated: (id: string, revision: string) => void) {
    this.#protocolUrl = protocolUrl;
    this.#onUpdated = onUpdated;
  }

  /** Draws these thumbnails again, after a short wait for further saves. */
  schedule(stale: readonly StaleThumbnail[]) {
    if (stale.length === 0) return;
    for (const { id, revision } of stale) this.#waiting.set(id, revision);
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => void this.#run(), SETTLE_DELAY_MS);
  }

  async #run() {
    if (this.#running) return; // the running loop picks up what was added
    this.#running = true;
    try {
      // `Map` keeps insertion order, so captures are drawn in the order they were announced.
      for (let next = this.#waiting.entries().next(); !next.done; next = this.#waiting.entries().next()) {
        const [id, revision] = next.value;
        this.#waiting.delete(id);
        try {
          if (await this.#update(id, revision)) this.#onUpdated(id, revision);
        } catch (error) {
          // The old thumbnail stays; the capture is listed as stale again on the next refresh.
          console.warn(`Could not update the thumbnail of ${id}`, error);
        }
      }
    } finally {
      this.#running = false;
    }
  }

  /** Draws and saves one thumbnail. Returns whether it was saved. */
  async #update(id: string, revision: string): Promise<boolean> {
    const parsed = parseEdits(await invoke<unknown>('load_edits', { id }));
    // Edits this version cannot read (say, from a newer version) are left as they are.
    if (!parsed.ok) return false;
    const { annotations, crop } = parsed.document;
    const headers = { 'capture-id': id, 'edits-revision': revision };
    if (annotations.length === 0 && !crop) {
      // Nothing to show: Rust makes the thumbnail from the original again.
      return invoke<boolean>('save_thumbnail', {}, { headers });
    }
    const png = await this.#draw({ originalUrl: `${this.#protocolUrl}original/${id}`, annotations, crop, maxSide: THUMBNAIL_MAX_SIDE });
    // A Uint8Array as the argument is sent as the raw request body, not as JSON.
    return invoke<boolean>('save_thumbnail', png, { headers });
  }

  /** Has the worker draw one thumbnail. Only one request is out at a time. */
  #draw(request: ThumbnailRequest): Promise<Uint8Array> {
    // Vite bundles the worker's code from this URL; `type: 'module'` lets it use imports.
    this.#worker ??= new Worker(new URL('./thumbnail-worker.ts', import.meta.url), { type: 'module' });
    const worker = this.#worker;
    return new Promise((resolve, reject) => {
      const answered = (event: MessageEvent<ThumbnailAnswer>) => {
        stop();
        if ('png' in event.data) resolve(new Uint8Array(event.data.png));
        else reject(new Error(event.data.error));
      };
      // The worker's code itself failed (it could not load, for example).
      const failed = (event: ErrorEvent) => {
        stop();
        reject(new Error(event.message || 'The thumbnail worker failed'));
      };
      const stop = () => {
        worker.removeEventListener('message', answered);
        worker.removeEventListener('error', failed);
      };
      worker.addEventListener('message', answered);
      worker.addEventListener('error', failed);
      worker.postMessage(request);
    });
  }
}
