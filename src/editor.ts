// Editor window for one capture (editor.html?id=<capture id>).
//
// The untouched original is drawn on a canvas with the capture's annotations on top.
// Annotations are objects (see src/editor/model.ts) kept in image-pixel coordinates, so
// zooming, panning, and display scaling never change them. Every edit creates a new
// document snapshot for undo, and the latest snapshot is saved to edits.json shortly
// after each change and when the window closes. original.png is never written.
//
// This file only wires the window up. The shared state lives in editor/state.ts and the
// page elements in editor/dom.ts; each concern has its own module (see docs/code-map.md).
// The modules call each other's functions but run no setup code when imported: the
// listeners are added here, in this order.
import { showError } from './editor/dom.ts';
import { installKeyboard } from './editor/keyboard.ts';
import { installCloseHandler, installQuitHandler, openCapture } from './editor/lifecycle.ts';
import { installPointerInput } from './editor/pointer.ts';
import { installToolbar, updateControls } from './editor/toolbar.ts';
import { installViewWatchers } from './editor/view.ts';

installPointerInput();
installKeyboard();
installToolbar();
installViewWatchers();
installCloseHandler();
installQuitHandler();

updateControls();
const id = new URLSearchParams(window.location.search).get('id');
if (id) {
  openCapture(id).catch(showError);
} else {
  showError('No capture was given to open.');
}
