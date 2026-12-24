// Main window: the capture library (a thumbnail grid, newest first) plus settings.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { type CaptureMetadata, describeSource, readVideoDuration } from './captures';
import { showContextMenu } from './context-menu';
import { formatDuration } from './duration.ts';
import { exportAsGif } from './gif-export.ts';
import { type StaleThumbnail, ThumbnailUpdater } from './thumbnails';
import { fitted, frameCount, type Trim } from './viewer/trim.ts';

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

/** The thumbnail's address. After an edited thumbnail was saved, `revision` makes the
 * address new, so the WebView loads the new picture instead of reusing the old one. */
const thumbnailUrl = (id: string, revision?: string) =>
  `${protocolUrl}thumbnail/${id}${revision ? `?v=${encodeURIComponent(revision)}` : ''}`;

// Draws the thumbnails of edited captures with their edits (TASK-22) and shows them.
const thumbnails = new ThumbnailUpdater(protocolUrl, (id, revision) => {
  const image = cards.get(id)?.querySelector<HTMLImageElement>('.thumbnail img');
  if (image) image.src = thumbnailUrl(id, revision);
});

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

/** The line icons drawn in index.html, as `<symbol id="icon-…">`. */
type IconName = 'copy-image' | 'link' | 'folder' | 'trash' | 'check';

/** Puts an icon in a button, replacing the one it had. */
function setIcon(button: HTMLButtonElement, name: IconName) {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(svgNamespace, 'svg');
  icon.classList.add('icon');
  icon.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', `#icon-${name}`);
  icon.append(use);
  button.replaceChildren(icon);
}

/** Names a button that only shows an icon: a tooltip, and the same text for screen readers. */
function setIconLabel(button: HTMLButtonElement, label: string) {
  button.title = label;
  button.setAttribute('aria-label', label);
}

/** One of the icon buttons under a capture's thumbnail. */
function iconButton(icon: IconName, label: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  setIcon(button, icon);
  setIconLabel(button, label);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(button);
  });
  return button;
}

/** Shows a short message at the bottom of the window for a moment, e.g. "Path copied". */
let noticeTimer = 0;
function showNotice(text: string) {
  let notice = document.querySelector<HTMLDivElement>('#notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'notice';
    notice.setAttribute('role', 'status');
    document.body.append(notice);
  }
  notice.textContent = text;
  notice.hidden = false;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (notice.hidden = true), 2000);
}

/**
 * The first click arms a Delete button or menu item ("Confirm delete"); a second click
 * within 3 seconds deletes. Returns true when the capture is being deleted.
 */
function armOrDelete(button: HTMLButtonElement, id: string): boolean {
  if (button.classList.contains('confirm')) {
    invoke('delete_capture', { id }).catch(showCaptureError);
    return true;
  }
  // A card's button shows an icon and keeps it; a menu item shows its label as text.
  const setLabel = (label: string) => {
    if (button.querySelector('.icon')) setIconLabel(button, label);
    else button.textContent = label;
  };
  button.classList.add('confirm');
  setLabel('Confirm delete');
  window.setTimeout(() => {
    button.classList.remove('confirm');
    setLabel('Delete');
  }, 3000);
  return false;
}

/** A card button that copies something, then shows a check mark for a moment. */
function copyButton(icon: IconName, label: string, copy: () => Promise<unknown>): HTMLButtonElement {
  let restoreTimer = 0;
  return iconButton(icon, label, (button) => {
    copy()
      .then(() => {
        button.classList.add('copied');
        setIcon(button, 'check');
        setIconLabel(button, 'Copied');
        window.clearTimeout(restoreTimer);
        restoreTimer = window.setTimeout(() => {
          button.classList.remove('copied');
          setIcon(button, icon);
          setIconLabel(button, label);
        }, 1500);
      })
      .catch(showCaptureError);
  });
}

/** The length shown on a recording's thumbnail. */
function durationBadge(recording: CaptureMetadata): HTMLSpanElement {
  const badge = document.createElement('span');
  badge.className = 'duration';
  const show = (ms: number) => (badge.textContent = `▶ ${formatDuration(ms / 1000)}`);
  if (recording.durationMs !== undefined) {
    show(recording.durationMs);
    return badge;
  }
  // The app or the computer stopped during this recording. The video knows how far it got.
  badge.textContent = '▶ unfinished';
  readVideoDuration(`${protocolUrl}video/${recording.id}`).then(
    (seconds) => {
      const durationMs = Math.round(seconds * 1000);
      show(durationMs);
      return invoke('set_recording_duration', { id: recording.id, durationMs });
    },
    () => (badge.textContent = 'Cannot be played'),
  ).catch(showCaptureError);
  return badge;
}

function createCard(capture: CaptureMetadata): HTMLLIElement {
  const card = document.createElement('li');
  card.className = 'card';

  // The actions on a capture, shared by the card's buttons and its right-click menu.
  const isRecording = capture.kind === 'recording';
  const openLabel = isRecording ? 'Play' : 'Open in editor';
  const openCapture = () => invoke('open_capture', { id: capture.id }).catch(showCaptureError);
  const copyImage = () => invoke('copy_capture_to_clipboard', { id: capture.id });
  const copyPath = () =>
    invoke<string>('copy_capture_path', { id: capture.id }).then((path) => showNotice(`Copied ${path}`));
  const showInFolder = () => invoke('reveal_capture', { id: capture.id }).catch(showCaptureError);

  /** Exports the part of a recording that is kept, as in the viewer. */
  const exportGif = async () => {
    // Asked for again, because the length of an unfinished recording is found out later.
    const { durationMs } = await invoke<CaptureMetadata>('get_capture', { id: capture.id });
    if (durationMs === undefined) throw new Error('This recording cannot be exported, because it cannot be played.');
    const trim = fitted(await invoke<Trim | null>('load_trim', { id: capture.id }), frameCount(durationMs / 1000));
    const path = await exportAsGif(capture.id, trim);
    if (path) showNotice(`Exported ${path}`);
  };

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'thumbnail';
  open.title = openLabel;
  const image = document.createElement('img');
  image.src = thumbnailUrl(capture.id);
  image.alt = '';
  // Only load thumbnails as they scroll into view, decoding off the main thread.
  image.loading = 'lazy';
  image.decoding = 'async';
  // The capture's size reserves the space; a crop can give the thumbnail another shape,
  // which `object-fit` in styles.css shows whole.
  image.width = capture.width;
  image.height = capture.height;
  open.append(image);
  if (isRecording) open.append(durationBadge(capture));
  open.addEventListener('click', () => openCapture());

  const info = document.createElement('div');
  info.className = 'card-info';
  const time = document.createElement('span');
  time.textContent = new Date(capture.capturedAt).toLocaleString();
  const details = document.createElement('span');
  details.className = 'hint';
  details.textContent = `${capture.width} × ${capture.height}`;
  details.title = describeSource(capture.source);
  info.append(time, details);

  const deleteButton = iconButton('trash', 'Delete', (button) => armOrDelete(button, capture.id));
  deleteButton.classList.add('danger');
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  // A video cannot be put on the clipboard as a picture, so recordings have no Copy image.
  if (!isRecording) actions.append(copyButton('copy-image', 'Copy image', copyImage));
  actions.append(
    copyButton('link', 'Copy path', copyPath),
    iconButton('folder', 'Show in folder', showInFolder),
    deleteButton,
  );

  const copyImageItem = {
    label: 'Copy image',
    run: () => void copyImage().then(() => showNotice('Image copied')).catch(showCaptureError),
  };

  // Right-click (or the keyboard's menu key) opens the app's own menu for this capture.
  card.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    // A menu opened from the keyboard has no pointer position; use the thumbnail instead.
    let { clientX: x, clientY: y } = event;
    if (x === 0 && y === 0) {
      const box = open.getBoundingClientRect();
      x = box.left + 12;
      y = box.top + 12;
    }
    showContextMenu(x, y, [
      { label: openLabel, run: () => void openCapture() },
      ...(isRecording ? [{ label: 'Export as GIF…', run: () => void exportGif().catch(showCaptureError) }] : [copyImageItem]),
      { label: 'Copy file path', run: () => void copyPath().catch(showCaptureError) },
      { label: 'Show in folder', run: () => void showInFolder() },
      { label: 'Delete', danger: true, run: (item) => (armOrDelete(item, capture.id) ? undefined : 'keep-open') },
    ]);
  });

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
  // Edited captures whose thumbnail does not show their latest edits yet.
  thumbnails.schedule(await invoke<StaleThumbnail[]>('stale_thumbnails'));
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

element<HTMLButtonElement>('#capture-options').addEventListener('click', () => {
  captureError.hidden = true;
  invoke('open_capture_options');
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
await listen<StaleThumbnail>('edits-saved', (event) => thumbnails.schedule([event.payload]));
await listen<string>('capture-failed', (event) => showCaptureError(event.payload));

libraryFolder.textContent = await invoke<string>('library_folder');
showHotkeyStatus(await invoke<HotkeyStatus>('get_hotkey_status'));
afterCaptureSelect.value = await invoke<string>('get_after_capture');
await refreshCaptures();
