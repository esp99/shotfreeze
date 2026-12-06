// Keyboard shortcuts for the editor window.
import { copyImage, exportImage } from './copy-export.ts';
import { deleteSelected, redoEdit, select, undoEdit } from './edits.ts';
import { shiftChanged, updateCursor } from './pointer.ts';
import { state } from './state.ts';
import { isTypingTarget } from './text-field.ts';
import { cancelCrop, setTool } from './toolbar.ts';
import { actualSize, fitToWindow, zoomStep } from './view.ts';

function keyDown(event: KeyboardEvent) {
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
  else if (key === 'delete' || key === 'backspace') deleteSelected();
  else if (key === 'escape' && tool === 'crop') cancelCrop();
  else if (key === 'escape') select(null);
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
