// Closing the editor with Esc.
import { getCurrentWindow } from '@tauri-apps/api/window';
import { runningExportWorked } from './copy-export.ts';
import { ui } from './dom.ts';
import { isChanged } from './state.ts';

/** Asks whether to close. Esc in the dialog means no. */
function confirmLeaving(): Promise<boolean> {
  const dialog = ui.leaveDialog;
  dialog.returnValue = ''; // Esc leaves this as it is, so an earlier answer must not remain
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'close'), { once: true });
  });
}

/** Closes the window, after a question if the image was changed since it was opened. Closing
 * goes the same way as the title bar's button, which saves first (lifecycle.ts). */
export async function leaveEditor() {
  if (isChanged() && !(await confirmLeaving())) return;
  if (await runningExportWorked()) await getCurrentWindow().close();
}
