// Loading a capture into the editor and saving before the window closes.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { type CaptureMetadata, describeSource } from '../captures';
import { showError, ui } from './dom.ts';
import { commitEdit, saver } from './edits.ts';
import { createHistory } from './history.ts';
import { parseEdits, sanitizeStyle, styleFor } from './model.ts';
import { sanitizeQuickStyles } from './quick-styles.ts';
import { state } from './state.ts';
import { finishTextEdit } from './text-editing.ts';
import { applyCrop, updateControls } from './toolbar.ts';
import { fitToWindow, resizeCanvas } from './view.ts';

const CLOSE_SAVE_TIMEOUT_MS = 5000;
/** Must stay below `QUIT_WAIT` in src-tauri/src/editor.rs, which waits for this editor. */
const QUIT_SAVE_TIMEOUT_MS = 2500;

const timeout = (ms: number) =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Saving took too long')), ms));

/** Turns everything still in progress into edits, so they get saved: the text being
 * typed, a previewed colour, and the crop being adjusted. */
function finishPendingEdits() {
  finishTextEdit();
  if (state.draft && !state.gesture) commitEdit(state.draft);
  // Closing while cropping keeps the crop as shown, like switching tools does.
  if (state.tool === 'crop' && !state.gesture) applyCrop();
}

/** Saves before the window goes away. Once a page listens for this, Tauri waits for the
 * handler and then closes the window, unless the handler calls `preventDefault()`. */
export function installCloseHandler() {
  void getCurrentWindow().onCloseRequested(async (event) => {
    finishPendingEdits();
    try {
      await Promise.race([saver.flush(), timeout(CLOSE_SAVE_TIMEOUT_MS)]);
    } catch (error) {
      if (!window.confirm(`Your latest edits could not be saved (${String(error)}). Close anyway?`)) {
        event.preventDefault();
      }
    }
  });
}

/** Quit from the tray: save, then tell Rust this editor is done. Rust exits once every
 * editor has answered, so a failed or slow save must not stop the answer. */
export function installQuitHandler() {
  void listen('app-quitting', async () => {
    finishPendingEdits();
    try {
      await Promise.race([saver.flush(), timeout(QUIT_SAVE_TIMEOUT_MS)]);
    } catch {
      // Nothing more can be done while quitting; the error is already shown in the window.
    }
    await invoke('editor_ready_to_quit');
  });
}

/** What `get_editor_styles` returns (settings.json); each part may be missing. */
interface SavedStyles {
  editorStyle?: unknown;
  toolStyles?: Record<string, unknown>;
  quickStyles?: unknown;
}

/** Sets the tools' styles and the quick styles from settings.json, repairing anything odd. */
function loadStyles(saved: SavedStyles) {
  state.defaultStyle = sanitizeStyle(saved.editorStyle);
  state.toolStyles = {};
  for (const [kind, style] of Object.entries(saved.toolStyles ?? {})) {
    state.toolStyles[kind] = styleFor(kind, sanitizeStyle(style, state.defaultStyle));
  }
  state.quickStyles = sanitizeQuickStyles(saved.quickStyles);
}

/** Loads the capture's metadata, edits, and original image, then shows it fitted. */
export async function openCapture(id: string) {
  state.captureId = id;
  const [capture, rawEdits, protocolUrl, savedStyles] = await Promise.all([
    invoke<CaptureMetadata>('get_capture', { id }),
    invoke<unknown>('load_edits', { id }),
    invoke<string>('snapshot_protocol_url'),
    invoke<SavedStyles>('get_editor_styles').catch((): SavedStyles => ({})),
  ]);
  ui.title.textContent = new Date(capture.capturedAt).toLocaleString();
  ui.details.textContent = `${capture.width} × ${capture.height} · ${describeSource(capture.source)}`;
  loadStyles(savedStyles);

  const parsed = parseEdits(rawEdits);
  if (parsed.ok) {
    state.history = createHistory(parsed.document);
    state.opened = parsed.document;
    if (parsed.skipped > 0) {
      showError(`${parsed.skipped} saved annotation(s) could not be read and will be dropped when this capture is edited.`);
    }
    const count = parsed.document.annotations.length;
    ui.saveStatus.textContent = rawEdits === null ? 'No edits yet' : `${count} annotation${count === 1 ? '' : 's'} loaded`;
  } else {
    state.readOnly = true;
    showError(parsed.reason);
  }

  const loaded = new Image();
  // The image comes from another origin (the snapshot protocol). Requesting it in CORS
  // mode, which the protocol allows, keeps the canvas readable (not "tainted"), so
  // export and blur can read its pixels back with getImageData or toBlob.
  loaded.crossOrigin = 'anonymous';
  loaded.src = `${protocolUrl}original/${capture.id}`;
  await loaded.decode();
  state.image = loaded;
  state.imageSize = { width: loaded.naturalWidth, height: loaded.naturalHeight };
  updateControls();
  fitToWindow();
  resizeCanvas();
}
