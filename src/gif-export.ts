// The dialog for exporting a recording as an animated GIF, used by the library and the viewer.
//
// It asks for the frame rate and the width, then shows the progress until the file is
// written. Rust (`viewer.rs`, `recording/gif.rs`) asks where to save and does the work.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Trim } from './viewer/trim.ts';
import { FRAME_RATES, type GifChoice, readChoice, rustOptions, WIDTHS } from './gif-options.ts';

const STORAGE_KEY = 'gif-export';

function select(label: string, options: { value: number; text: string }[], chosen: number) {
  const row = document.createElement('label');
  const list = document.createElement('select');
  for (const { value, text } of options) list.add(new Option(text, String(value), false, value === chosen));
  row.append(label, list);
  return { row, list };
}

function button(text: string, primary = false) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.classList.toggle('primary', primary);
  return element;
}

/**
 * Asks for the options and exports the frames in `range`. Resolves with the path that was
 * written, or null when the user cancelled.
 */
export async function exportAsGif(id: string, range: Trim): Promise<string | null> {
  const choice = readChoice(localStorage.getItem(STORAGE_KEY));
  const dialog = document.createElement('dialog');
  dialog.className = 'gif-dialog';
  const title = document.createElement('h2');
  title.textContent = 'Export as GIF';
  const rate = select('Pictures per second', FRAME_RATES.map((value) => ({ value, text: String(value) })), choice.framesPerSecond);
  const width = select('Width', WIDTHS.map((value) => ({ value, text: value === 0 ? 'As recorded' : `At most ${value} pixels` })), choice.maxWidth);
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.textContent = 'GIFs have no sound and get large quickly. Fewer pictures and a smaller width help.';
  const cancel = button('Cancel');
  const start = button('Export…', true);
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  buttons.append(cancel, start);
  dialog.append(title, rate.row, width.row, message, buttons);
  document.body.append(dialog);

  let exporting = false;
  const stopListening = await listen<number>('export-progress', (event) => {
    if (exporting) message.textContent = `Exporting… ${Math.round(event.payload * 100)}%`;
  });
  const setExporting = (value: boolean) => {
    exporting = value;
    start.disabled = rate.list.disabled = width.list.disabled = value;
  };

  return new Promise((resolve) => {
    const close = (path: string | null) => {
      stopListening();
      dialog.remove();
      resolve(path);
    };
    // While exporting, Cancel stops the export, which then ends the dialog. Esc does the same.
    const cancelOrClose = () => {
      if (exporting) void invoke('cancel_export', { id });
      else close(null);
    };
    cancel.addEventListener('click', cancelOrClose);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      cancelOrClose();
    });
    // The page's own shortcuts must not act behind the dialog.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    start.addEventListener('click', async () => {
      const chosen: GifChoice = { framesPerSecond: Number(rate.list.value), maxWidth: Number(width.list.value) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chosen));
      message.classList.remove('error');
      message.textContent = 'Choose where to save it';
      setExporting(true);
      try {
        close(await invoke<string | null>('export_recording_as_gif', { id, range, options: rustOptions(chosen) }));
      } catch (error) {
        setExporting(false);
        message.classList.add('error');
        message.textContent = String(error);
      }
    });
    dialog.showModal();
    start.focus();
  });
}
