// The editor page's elements (editor.html), looked up once, and the status messages.
import type { SaveState } from './autosave.ts';

const element = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

const canvas = element<HTMLCanvasElement>('#canvas');

export const ui = {
  title: element<HTMLSpanElement>('#capture-title'),
  details: element<HTMLSpanElement>('#capture-details'),
  errorMessage: element<HTMLParagraphElement>('#editor-error'),
  stage: element<HTMLDivElement>('#stage'),
  canvas,
  // `willReadFrequently` keeps the canvas on the CPU, like the export canvas (export.ts).
  // The browser's GPU drawing antialiases edges and blurs shadows differently, so with
  // a GPU canvas Copy and Export did not match the editor at 100% (TASK-35). Drawing a
  // frame on the CPU takes a few milliseconds even for a 4K capture.
  context: canvas.getContext('2d', { willReadFrequently: true })!,
  toolButtons: [...document.querySelectorAll<HTMLButtonElement>('button.tool')],
  /** The inspector panel (inspector.ts). */
  inspector: {
    toggleButton: element<HTMLButtonElement>('#toggle-inspector'),
    icon: element<SVGUseElement>('#inspector-icon'),
    title: element<HTMLSpanElement>('#inspector-title'),
    hint: element<HTMLParagraphElement>('#inspector-hint'),
    fields: element<HTMLFieldSetElement>('#inspector-fields'),
    quickSection: element<HTMLElement>('#section-quick'),
    quickStyles: element<HTMLDivElement>('#quick-styles'),
    saveQuickStyleButton: element<HTMLButtonElement>('#save-quick-style'),
    textSection: element<HTMLElement>('#section-text'),
    textSwatches: element<HTMLDivElement>('#text-swatches'),
    outlineSection: element<HTMLElement>('#section-outline'),
    outlineTitle: element<HTMLHeadingElement>('#outline-title'),
    outlineSwatches: element<HTMLDivElement>('#outline-swatches'),
    outlineNone: element<HTMLButtonElement>('#outline-none'),
    widthRow: element<HTMLDivElement>('#width-row'),
    widthInput: element<HTMLInputElement>('#style-width'),
    widthOutput: element<HTMLOutputElement>('#style-width-value'),
    fillSection: element<HTMLElement>('#section-fill'),
    fillSwitch: element<HTMLInputElement>('#style-fill'),
    fillBody: element<HTMLDivElement>('#fill-body'),
    fillSwatches: element<HTMLDivElement>('#fill-swatches'),
    opacityInput: element<HTMLInputElement>('#style-opacity'),
    opacityOutput: element<HTMLOutputElement>('#style-opacity-value'),
    headsSection: element<HTMLElement>('#section-heads'),
    headButtons: [...document.querySelectorAll<HTMLButtonElement>('#section-heads button')],
    redactionSection: element<HTMLElement>('#section-redaction'),
    cropSection: element<HTMLElement>('#section-crop'),
    arrangeSection: element<HTMLElement>('#section-arrange'),
    deleteButton: element<HTMLButtonElement>('#delete'),
  },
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
  /** Asks before Esc closes an image that was changed (leave.ts). */
  leaveDialog: element<HTMLDialogElement>('#leave-dialog'),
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
