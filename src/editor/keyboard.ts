// Keyboard shortcuts for the editor window.
import { copyImage, exportImage } from './copy-export.ts';
import { ui } from './dom.ts';
import { deleteSelected, nudgeSelected, redoEdit, select, undoEdit } from './edits.ts';
import { leaveEditor } from './leave.ts';
import { cancelMarquee, shiftChanged, updateCursor } from './pointer.ts';
import { state } from './state.ts';
import { isTypingTarget } from './text-field.ts';
import { cancelCrop, setTool } from './toolbar.ts';
import { actualSize, fitToWindow, zoomStep } from './view.ts';

/** The direction each arrow key moves the selected annotations in (image y grows downwards). */
const ARROWS: Record<string, { x: number; y: number }> = {
  arrowleft: { x: -1, y: 0 },
  arrowright: { x: 1, y: 0 },
  arrowup: { x: 0, y: -1 },
  arrowdown: { x: 0, y: 1 },
};
/** How far an arrow key moves with Shift held, in image pixels (1 without). */
const LARGE_NUDGE = 10;

/** Esc goes one step back: it ends what is being done, then drops the selection, and with
 * nothing left to drop it closes the window. */
function stepBack() {
  if (state.tool === 'crop') cancelCrop();
  else if (cancelMarquee() || state.gesture) return; // a drag goes on until the button is released
  else if (state.selectedIds.length > 0) select([]);
  else void leaveEditor();
}

function keyDown(event: KeyboardEvent) {
  // The question before closing handles its own keys.
  if (ui.leaveDialog.open) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    // A key held down steps back once, so it cannot run on into closing the window.
    if (!event.repeat) stepBack();
    return;
  }
  // Shortcuts must not fire while the user types into a text box or a toolbar control.
  if (isTypingTarget(event.target)) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const { tool } = state;
  let handled = true;
  if (ctrl && key === 'z' && !event.shiftKey) undoEdit();
  else if (ctrl && (key === 'y' || (key === 'z' && event.shiftKey))) redoEdit();
  else if (ctrl && key === '0') fitToWindow();
  else if (ctrl && key === '1') actualSize();
  else if (ctrl && (key === '=' || key === '+')) zoomStep(1);
  else if (ctrl && key === '-') zoomStep(-1);
  else if (ctrl && key === 'c' && !event.shiftKey) copyImage();
  else if (ctrl && key === 's' && !event.shiftKey) exportImage();
  else if (ctrl) handled = false;
  else if (key in ARROWS) {
    const distance = event.shiftKey ? LARGE_NUDGE : 1;
    handled = !event.altKey && nudgeSelected(ARROWS[key].x * distance, ARROWS[key].y * distance, event.repeat);
  } else if (key === 'delete' || key === 'backspace') deleteSelected();
  // Enter applies the crop. Handling it here (and preventing the default below) also
  // stops Enter from clicking a toolbar button that still has the focus.
  else if (key === 'enter' && tool === 'crop') setTool('select');
  else if (key === 'v') setTool('select');
  else if (key === 'r') setTool('rectangle');
  else if (key === 'a') setTool('arrow');
  else if (key === 'l') setTool('line');
  else if (key === 'e') setTool('ellipse');
  else if (key === 'b') setTool('blur');
  else if (key === 'p') setTool('pixelate');
  else if (key === 'h') setTool('highlight');
  else if (key === 't') setTool('text');
  else if (key === 'k') setTool('callout');
  else if (key === 'n') setTool('step');
  else if (key === 'c') setTool('crop');
  else if (key === 'shift') {
    shiftChanged(true);
    handled = false;
  } else if (key === ' ') {
    state.spaceHeld = true;
    updateCursor(null);
  } else handled = false;
  if (handled) event.preventDefault();
}

export function installKeyboard() {
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', (event) => {
    if (event.key === 'Shift') shiftChanged(false);
    if (event.key === ' ') {
      state.spaceHeld = false;
      updateCursor(null);
    }
  });
  window.addEventListener('blur', () => {
    state.spaceHeld = false;
  });
}
