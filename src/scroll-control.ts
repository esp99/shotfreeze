// Scrolling capture control: a small bar next to the region being captured.
//
// The capture itself runs in Rust (`scroll_capture.rs`), which sends the current status
// with the `scroll-capture-status` event. The window is excluded from screen capture,
// so it never shows up in the stitched image.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** Mirrors `ScrollStatus` in `scroll_capture.rs`. */
interface ScrollStatus {
  phase: 'scrolling' | 'paused' | 'stuck' | 'manual' | 'manualLost' | 'saving';
  /** Height of the stitched image so far, in pixels. */
  height: number;
  width: number;
}

const message = document.querySelector<HTMLSpanElement>('#message')!;
const buttons = document.querySelector<HTMLSpanElement>('#buttons')!;

function button(label: string, action: string, primary = false): HTMLButtonElement {
  const element = document.createElement('button');
  element.textContent = label;
  element.classList.toggle('primary', primary);
  element.addEventListener('click', () => invoke('scroll_capture_request', { action }));
  return element;
}

function show(status: ScrollStatus | null) {
  if (!status) return;
  const size = `${status.width} × ${status.height} px`;
  switch (status.phase) {
    case 'scrolling':
      message.textContent = `Scrolling… ${size} · Esc or click to stop`;
      buttons.replaceChildren(button('Stop', 'stop', true), button('Cancel', 'cancel'));
      break;
    case 'paused':
      message.textContent = `Paused at ${size} · point at the area to go on`;
      buttons.replaceChildren(button('Stop', 'stop', true), button('Cancel', 'cancel'));
      break;
    case 'stuck':
      message.textContent = 'This window did not scroll. Scroll it yourself?';
      buttons.replaceChildren(button('Scroll by hand', 'manual', true), button('Save as is', 'stop'), button('Cancel', 'cancel'));
      break;
    case 'manual':
      message.textContent = `Scroll down slowly… ${size} · Esc or Done to finish`;
      buttons.replaceChildren(button('Done', 'stop', true), button('Cancel', 'cancel'));
      break;
    case 'manualLost':
      message.textContent = `Too fast: scroll back up a little · ${size}`;
      buttons.replaceChildren(button('Done', 'stop', true), button('Cancel', 'cancel'));
      break;
    case 'saving':
      message.textContent = `Saving ${size}…`;
      buttons.replaceChildren();
      break;
  }
}

await listen<ScrollStatus>('scroll-capture-status', (event) => show(event.payload));
show(await invoke<ScrollStatus | null>('scroll_capture_status'));
