// Main window: hotkey settings and a plain list of stored captures.
// The full library view with thumbnails comes in TASK-8.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type CaptureSource = { kind: 'monitor'; name: string } | { kind: 'window'; title: string };

interface CaptureMetadata {
  id: string;
  capturedAt: string;
  width: number;
  height: number;
  source: CaptureSource;
}

interface HotkeyStatus {
  shortcut: string;
  registered: boolean;
  error: string | null;
}

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const hotkeyForm = element<HTMLFormElement>('#hotkey-form');
const hotkeyInput = element<HTMLInputElement>('#hotkey-input');
const hotkeyStatus = element<HTMLParagraphElement>('#hotkey-status');
const captureList = element<HTMLUListElement>('#capture-list');
const captureCount = element<HTMLSpanElement>('#capture-count');
const captureError = element<HTMLParagraphElement>('#capture-error');
const libraryFolder = element<HTMLElement>('#library-folder');

function showHotkeyStatus(status: HotkeyStatus) {
  hotkeyInput.value = status.shortcut;
  hotkeyStatus.classList.toggle('error', status.error !== null);
  hotkeyStatus.textContent = status.error ?? `${status.shortcut} starts a capture from any app.`;
}

function describeSource(source: CaptureSource): string {
  return source.kind === 'monitor' ? `Monitor ${source.name}` : `Window "${source.title}"`;
}

async function refreshCaptures() {
  const captures = await invoke<CaptureMetadata[]>('list_captures');
  captureCount.textContent = `(${captures.length})`;
  captureList.replaceChildren(
    ...captures.map((capture) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      const time = new Date(capture.capturedAt).toLocaleString();
      label.textContent = `${time} · ${capture.width}×${capture.height} · ${describeSource(capture.source)}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.addEventListener('click', () => {
        invoke('delete_capture', { id: capture.id }).catch(showCaptureError);
      });
      item.append(label, remove);
      return item;
    }),
  );
}

function showCaptureError(error: unknown) {
  captureError.hidden = false;
  captureError.textContent = String(error);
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

element<HTMLButtonElement>('#capture-now').addEventListener('click', () => {
  captureError.hidden = true;
  invoke('capture_now');
});

await listen<HotkeyStatus>('hotkey-status', (event) => showHotkeyStatus(event.payload));
await listen('library-changed', () => {
  captureError.hidden = true;
  refreshCaptures();
});
await listen<string>('capture-failed', (event) => showCaptureError(event.payload));

libraryFolder.textContent = await invoke<string>('library_folder');
showHotkeyStatus(await invoke<HotkeyStatus>('get_hotkey_status'));
await refreshCaptures();
