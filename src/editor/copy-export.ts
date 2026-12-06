// Copy (to the clipboard) and Export (to a PNG file) of the edited image.
import { invoke } from '@tauri-apps/api/core';
import { showStatus, ui } from './dom.ts';
import { canvasToPng, renderEditedImage } from './export.ts';
import { currentDocument, state } from './state.ts';

/** Set while a copy or export runs, so a held-down shortcut doesn't start several. */
let exporting = false;

/**
 * Flattens the original and the annotations as the editor shows them into PNG bytes at
 * the original's resolution. Only reads the editor's state: nothing is saved, so
 * edits.json and original.png are left alone.
 */
async function editedImagePng(): Promise<Uint8Array> {
  if (!state.image) throw new Error('The capture has not loaded yet');
  // The applied crop (TASK-10) limits the output; without one the whole image is exported.
  const document = currentDocument();
  return canvasToPng(renderEditedImage(state.image, document.annotations, document.crop));
}

/** Runs a copy or export with its button disabled and reports the result. */
async function runExport(action: () => Promise<string | null>, failurePrefix: string) {
  if (exporting || !state.image || state.gesture) return;
  exporting = true;
  ui.copyButton.disabled = ui.exportButton.disabled = true;
  try {
    const message = await action();
    if (message) showStatus(message);
  } catch (error) {
    showStatus(`${failurePrefix}: ${String(error)}`, true);
  } finally {
    exporting = false;
    ui.copyButton.disabled = ui.exportButton.disabled = false;
  }
}

export function copyImage() {
  void runExport(async () => {
    showStatus('Copying…');
    // A Uint8Array as the argument is sent as the raw request body, not as JSON.
    await invoke('copy_png_to_clipboard', await editedImagePng());
    return 'Copied to the clipboard';
  }, 'Could not copy');
}

export function exportImage() {
  void runExport(async () => {
    showStatus('Exporting…');
    const png = await editedImagePng();
    // Rust shows the save dialog, so the page never handles file paths itself.
    const path = await invoke<string | null>('export_png', png, { headers: { 'capture-id': state.captureId } });
    if (path === null) {
      showStatus('Export cancelled');
      return null;
    }
    return `Exported to ${path}`;
  }, 'Could not export');
}
