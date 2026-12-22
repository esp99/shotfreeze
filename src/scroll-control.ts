// Scrolling capture control: a small bar next to the region being captured.
//
// The capture itself runs in Rust (`scroll_capture.rs`), which sends the current status
// with the `scroll-capture-status` event. The window is excluded from screen capture,
// so it never shows up in the stitched image. What it says is in `scroll-status.ts`.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { barContent, sameButtons, type BarButton, type ScrollStatus } from './scroll-status.ts';

const message = document.querySelector<HTMLSpanElement>('#message')!;
const buttons = document.querySelector<HTMLSpanElement>('#buttons')!;
let shownButtons: BarButton[] = [];

function buttonElement({ label, action, primary }: BarButton): HTMLButtonElement {
  const element = document.createElement('button');
  element.textContent = label;
  element.classList.toggle('primary', primary ?? false);
  element.addEventListener('click', () => invoke('scroll_capture_request', { action }));
  return element;
}

function show(status: ScrollStatus | null) {
  if (!status) return;
  const content = barContent(status);
  message.textContent = content.text;
  // A reason for a failure can be longer than one line.
  message.classList.toggle('two-lines', status.phase === 'failed');
  // A status arrives after every scroll step. Replacing a button while it is held down
  // would lose the click, so the buttons stay unless they really change.
  if (!sameButtons(shownButtons, content.buttons)) {
    shownButtons = content.buttons;
    buttons.replaceChildren(...content.buttons.map(buttonElement));
  }
}

await listen<ScrollStatus>('scroll-capture-status', (event) => show(event.payload));
show(await invoke<ScrollStatus | null>('scroll_capture_status'));
