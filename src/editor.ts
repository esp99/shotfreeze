// Editor window for one capture (editor.html?id=<capture id>).
//
// For now it shows the untouched original and loads the capture's saved edits.
// TASK-9 adds the canvas with zoom, pan, and editable annotation objects on top.
import { invoke } from '@tauri-apps/api/core';
import { type CaptureMetadata, describeSource } from './captures';

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const title = element<HTMLSpanElement>('#capture-title');
const details = element<HTMLSpanElement>('#capture-details');
const editsSummary = element<HTMLSpanElement>('#edits-summary');
const errorMessage = element<HTMLParagraphElement>('#editor-error');
const image = element<HTMLImageElement>('#capture-image');
const stage = element<HTMLDivElement>('#stage');
const fitToWindow = element<HTMLInputElement>('#fit-to-window');

/** Saved edits as stored in edits.json. The shape is defined by TASK-9. */
type SavedEdits = { annotations?: unknown[] } | null;

function showError(error: unknown) {
  errorMessage.hidden = false;
  errorMessage.textContent = String(error);
}

function applyFit() {
  stage.classList.toggle('fit', fitToWindow.checked);
}

async function openCapture(id: string) {
  const [capture, edits, protocolUrl] = await Promise.all([
    invoke<CaptureMetadata>('get_capture', { id }),
    invoke<SavedEdits>('load_edits', { id }),
    invoke<string>('snapshot_protocol_url'),
  ]);
  title.textContent = new Date(capture.capturedAt).toLocaleString();
  details.textContent = `${capture.width} × ${capture.height} · ${describeSource(capture.source)}`;
  const count = edits?.annotations?.length ?? 0;
  editsSummary.textContent = edits ? `${count} saved annotation${count === 1 ? '' : 's'}` : 'No edits yet';

  // Show the image at its real pixel size when not fitted: CSS pixels are scaled by the
  // display, so divide by devicePixelRatio to get one image pixel per screen pixel.
  image.style.setProperty('--natural-width', `${capture.width / window.devicePixelRatio}px`);
  image.src = `${protocolUrl}original/${capture.id}`;
}

fitToWindow.addEventListener('change', applyFit);
applyFit();

const id = new URLSearchParams(window.location.search).get('id');
if (id) {
  openCapture(id).catch(showError);
} else {
  showError('No capture was given to open.');
}
