// Recording bar: countdown, elapsed time, Stop and Cancel.
//
// The recording runs in Rust (`record_session.rs`), which sends the current status with
// the `record-status` event. The window is excluded from screen capture. What it says is
// in `record-status.ts`.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { barContent, sameButtons, type BarButton, type RecordStatus } from './record-status.ts';

/** How long Cancel waits for the second click that deletes the recording. */
const CONFIRM_MS = 3000;

const message = document.querySelector<HTMLSpanElement>('#message')!;
const buttons = document.querySelector<HTMLSpanElement>('#buttons')!;
const dot = document.querySelector<HTMLSpanElement>('#dot')!;
let status: RecordStatus | null = null;
let shownButtons: BarButton[] = [];

function run(button: BarButton, element: HTMLButtonElement) {
  switch (button.action) {
    case 'soundOn':
    case 'soundOff':
      invoke('set_record_sound', { source: 'computer', on: button.action === 'soundOn' });
      return;
    case 'microphoneOn':
    case 'microphoneOff':
      invoke('set_record_sound', { source: 'microphone', on: button.action === 'microphoneOn' });
      return;
  }
  // Cancel sits next to Stop and deletes the recording, so it asks once more.
  if (button.action === 'cancel' && status?.phase === 'recording' && !element.classList.contains('confirm')) {
    element.classList.add('confirm');
    element.textContent = 'Delete?';
    window.setTimeout(() => {
      element.classList.remove('confirm');
      element.textContent = button.label;
    }, CONFIRM_MS);
    return;
  }
  invoke('record_request', { action: button.action });
}

function buttonElement(button: BarButton): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = button.label;
  element.title = button.title ?? '';
  element.disabled = button.disabled ?? false;
  element.classList.toggle('primary', button.primary ?? false);
  element.addEventListener('click', () => run(button, element));
  return element;
}

function show(next: RecordStatus | null) {
  if (!next) return;
  status = next;
  const content = barContent(next);
  message.textContent = content.text;
  // A message or a note can be longer than one line.
  message.classList.toggle('two-lines', next.phase === 'message' || (next.phase === 'recording' && next.note !== null));
  message.classList.toggle('warning', content.warning ?? false);
  dot.hidden = !content.live;
  // Replacing a button while it is held down would lose the click, so the buttons stay
  // unless they really change.
  if (!sameButtons(shownButtons, content.buttons)) {
    shownButtons = content.buttons;
    buttons.replaceChildren(...content.buttons.map(buttonElement));
  }
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !status) return;
  // Before the recording starts there is nothing to save.
  const action = status.phase === 'recording' ? 'stop' : status.phase === 'message' ? 'close' : 'cancel';
  invoke('record_request', { action });
});
window.addEventListener('contextmenu', (event) => event.preventDefault());

await listen<RecordStatus>('record-status', (event) => show(event.payload));
show(await invoke<RecordStatus | null>('record_status'));
