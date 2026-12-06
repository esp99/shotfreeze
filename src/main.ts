// Main window: the capture library (a thumbnail grid, newest first) plus settings.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { type CaptureMetadata, describeSource } from './captures';

interface HotkeyStatus {
  shortcut: string;
  registered: boolean;
  error: string | null;
}

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const hotkeyForm = element<HTMLFormElement>('#hotkey-form');
const hotkeyInput = element<HTMLInputElement>('#hotkey-input');
const hotkeyStatus = element<HTMLParagraphElement>('#hotkey-status');
const hotkeyWarning = element<HTMLParagraphElement>('#hotkey-warning');
const settingsPanel = element<HTMLElement>('#settings');
const settingsToggle = element<HTMLButtonElement>('#toggle-settings');
const captureGrid = element<HTMLUListElement>('#capture-grid');
const captureCount = element<HTMLSpanElement>('#capture-count');
const captureError = element<HTMLParagraphElement>('#capture-error');
const emptyLibrary = element<HTMLParagraphElement>('#empty-library');
const emptyHotkey = element<HTMLElement>('#empty-hotkey');
const libraryFolder = element<HTMLElement>('#library-folder');
const afterCaptureSelect = element<HTMLSelectElement>('#after-capture');
const afterCaptureStatus = element<HTMLParagraphElement>('#after-capture-status');

const protocolUrl = await invoke<string>('snapshot_protocol_url');

// Cards are kept by capture ID and reused when the library refreshes, so existing
// thumbnails don't reload and flicker each time a new capture arrives.
const cards = new Map<string, HTMLLIElement>();

function showHotkeyStatus(status: HotkeyStatus) {
  hotkeyInput.value = status.shortcut;
  emptyHotkey.textContent = status.shortcut;
  hotkeyStatus.classList.toggle('error', status.error !== null);
  hotkeyStatus.textContent = status.error ?? `${status.shortcut} starts a capture from any app.`;
  hotkeyWarning.hidden = status.error === null;
  hotkeyWarning.textContent = status.error ?? '';
}

function showCaptureError(error: unknown) {
  captureError.hidden = false;
  captureError.textContent = String(error);
}

function actionButton(label: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(button);
  });
  return button;
}

/** Briefly replaces a button's label, e.g. "Copied". */
function flashLabel(button: HTMLButtonElement, text: string) {
  const original = button.dataset.label ?? button.textContent ?? '';
  button.dataset.label = original;
  button.textContent = text;
  window.setTimeout(() => (button.textContent = original), 1500);
}

function createCard(capture: CaptureMetadata): HTMLLIElement {
  const card = document.createElement('li');
  card.className = 'card';

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'thumbnail';
  open.title = 'Open in editor';
  const image = document.createElement('img');
  image.src = `${protocolUrl}thumbnail/${capture.id}`;
  image.alt = '';
  // Only load thumbnails as they scroll into view, decoding off the main thread.
  image.loading = 'lazy';
  image.decoding = 'async';
  image.width = capture.width;
  image.height = capture.height;
  open.append(image);
  open.addEventListener('click', () => invoke('open_capture', { id: capture.id }).catch(showCaptureError));

  const info = document.createElement('div');
  info.className = 'card-info';
  const time = document.createElement('span');
  time.textContent = new Date(capture.capturedAt).toLocaleString();
  const details = document.createElement('span');
  details.className = 'hint';
  details.textContent = `${capture.width} × ${capture.height}`;
  details.title = describeSource(capture.source);
  info.append(time, details);

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    actionButton('Copy', (button) => {
      invoke('copy_capture_to_clipboard', { id: capture.id })
        .then(() => flashLabel(button, 'Copied'))
        .catch(showCaptureError);
    }),
    actionButton('Show in folder', () => {
      invoke('reveal_capture', { id: capture.id }).catch(showCaptureError);
    }),
    actionButton('Delete', (button) => {
      // The first click arms the button, a second click within 3 seconds deletes.
      if (button.classList.contains('confirm')) {
        invoke('delete_capture', { id: capture.id }).catch(showCaptureError);
        return;
      }
      button.classList.add('confirm');
      button.textContent = 'Confirm delete';
      window.setTimeout(() => {
        button.classList.remove('confirm');
        button.textContent = 'Delete';
      }, 3000);
    }),
  );

  card.append(open, info, actions);
  return card;
}

async function refreshCaptures() {
  const captures = await invoke<CaptureMetadata[]>('list_captures');
  captureCount.textContent = `(${captures.length})`;
  emptyLibrary.hidden = captures.length > 0;

  const current = new Set(captures.map((capture) => capture.id));
  for (const [id, card] of cards) {
    if (!current.has(id)) {
      card.remove();
      cards.delete(id);
    }
  }
  // `replaceChildren` with the reused nodes puts them in the new order in one step.
  captureGrid.replaceChildren(
    ...captures.map((capture) => {
      let card = cards.get(capture.id);
      if (!card) {
        card = createCard(capture);
        cards.set(capture.id, card);
      }
      return card;
    }),
  );
}

hotkeyForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    showHotkeyStatus(await invoke<HotkeyStatus>('set_capture_hotkey', { shortcut: hotkeyInput.value }));
  } catch (error) {
    hotkeyStatus.classList.add('error');
    hotkeyStatus.textContent = String(error);
  }
});

afterCaptureSelect.addEventListener('change', async () => {
  try {
    afterCaptureSelect.value = await invoke<string>('set_after_capture', { action: afterCaptureSelect.value });
    afterCaptureStatus.classList.remove('error');
    afterCaptureStatus.textContent = 'Saved. Every capture is saved to the library first.';
  } catch (error) {
    afterCaptureStatus.classList.add('error');
    afterCaptureStatus.textContent = String(error);
  }
});

settingsToggle.addEventListener('click', () => {
  settingsPanel.hidden = !settingsPanel.hidden;
  settingsToggle.setAttribute('aria-expanded', String(!settingsPanel.hidden));
});

element<HTMLButtonElement>('#capture-now').addEventListener('click', () => {
  captureError.hidden = true;
  invoke('capture_now');
});

await listen<HotkeyStatus>('hotkey-status', (event) => showHotkeyStatus(event.payload));
await listen('library-changed', () => {
  captureError.hidden = true;
  refreshCaptures().catch(showCaptureError);
});
await listen<string>('capture-failed', (event) => showCaptureError(event.payload));

libraryFolder.textContent = await invoke<string>('library_folder');
showHotkeyStatus(await invoke<HotkeyStatus>('get_hotkey_status'));
afterCaptureSelect.value = await invoke<string>('get_after_capture');
await refreshCaptures();
