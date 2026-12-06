// The editor page's elements (editor.html), looked up once, and the status messages.
import type { SaveState } from './autosave.ts';

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const canvas = element<HTMLCanvasElement>('#canvas');

export const ui = {
  title: element<HTMLSpanElement>('#capture-title'),
  details: element<HTMLSpanElement>('#capture-details'),
  errorMessage: element<HTMLParagraphElement>('#editor-error'),
  stage: element<HTMLDivElement>('#stage'),
  canvas,
  context: canvas.getContext('2d')!,
  toolButtons: [...document.querySelectorAll<HTMLButtonElement>('button.tool')],
  colorInput: element<HTMLInputElement>('#style-color'),
  widthSelect: element<HTMLSelectElement>('#style-width'),
  fillCheckbox: element<HTMLInputElement>('#style-fill'),
  deleteButton: element<HTMLButtonElement>('#delete'),
  resetCropButton: element<HTMLButtonElement>('#reset-crop'),
  cropHint: element<HTMLSpanElement>('#crop-hint'),
  undoButton: element<HTMLButtonElement>('#undo'),
  redoButton: element<HTMLButtonElement>('#redo'),
  zoomOutButton: element<HTMLButtonElement>('#zoom-out'),
  zoomInButton: element<HTMLButtonElement>('#zoom-in'),
  zoomFitButton: element<HTMLButtonElement>('#zoom-fit'),
  zoomActualButton: element<HTMLButtonElement>('#zoom-actual'),
  zoomLabel: element<HTMLSpanElement>('#zoom-level'),
  saveStatus: element<HTMLSpanElement>('#save-status'),
  copyButton: element<HTMLButtonElement>('#copy-image'),
  exportButton: element<HTMLButtonElement>('#export-png'),
  fontSizeSelect: element<HTMLSelectElement>('#font-size'),
  textFieldElement: element<HTMLTextAreaElement>('#text-field'),
};

export function showError(error: unknown) {
  ui.errorMessage.hidden = false;
  ui.errorMessage.textContent = String(error);
}

export function showSaveState(state: SaveState, error?: unknown) {
  ui.saveStatus.classList.toggle('failed', state === 'failed');
  ui.saveStatus.textContent =
    state === 'saved' ? 'All changes saved' : state === 'failed' ? `Could not save: ${String(error)}` : 'Saving…';
}

/** Shows a message (such as the outcome of a copy) where the save state is normally shown. */
export function showStatus(message: string, failed = false) {
  ui.saveStatus.classList.toggle('failed', failed);
  ui.saveStatus.textContent = message;
}
