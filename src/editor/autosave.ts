// Saves edits shortly after each change, one save at a time, so nothing is lost and the
// disk is not written on every mouse move. The editor page passes in the actual save
// function (a Tauri command); tests pass a fake one.

export type SaveState = 'saved' | 'pending' | 'saving' | 'failed';

export interface AutoSaverOptions<T> {
  save: (value: T) => Promise<void>;
  /** Milliseconds to wait after the last change before saving. */
  delay: number;
  onStateChange?: (state: SaveState, error?: unknown) => void;
}

export class AutoSaver<T> {
  #options: AutoSaverOptions<T>;
  /** The latest value that has not been handed to `save` yet. */
  #pending: { value: T } | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running: Promise<void> | null = null;
  #state: SaveState = 'saved';

  constructor(options: AutoSaverOptions<T>) {
    this.#options = options;
  }

  get state(): SaveState {
    return this.#state;
  }

  /** Call after every change. Only the latest value is saved. */
  schedule(value: T): void {
    this.#pending = { value };
    this.#setState('pending');
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      // Failures are reported through onStateChange; the value is retried later.
      this.flush().catch(() => undefined);
    }, this.#options.delay);
  }

  /** Saves any pending value now and waits until everything is written. */
  async flush(): Promise<void> {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    // Wait for a save already in progress, so saves never overlap or finish out of order.
    // A failure there was already reported through onStateChange.
    while (this.#running) await this.#running.catch(() => undefined);
    if (!this.#pending) return;
    const { value } = this.#pending;
    this.#pending = null;
    this.#setState('saving');
    this.#running = this.#options
      .save(value)
      .then(
        () => this.#setState(this.#pending ? 'pending' : 'saved'),
        (error: unknown) => {
          // Keep the value so the next change or flush retries it.
          if (!this.#pending) this.#pending = { value };
          this.#setState('failed', error);
          throw error;
        },
      )
      .finally(() => {
        this.#running = null;
      });
    await this.#running;
  }

  #setState(state: SaveState, error?: unknown): void {
    this.#state = state;
    this.#options.onStateChange?.(state, error);
  }
}
