# Code map

- `src-tauri/src/main.rs` sets up the app: plugins, shared state, Tauri commands, and hide-on-close.
- `src-tauri/src/tray.rs` creates the tray icon and menu.
- `src-tauri/src/hotkey.rs` registers the global hotkey and reports conflicts, including the Snipping Tool setting.
- `src-tauri/src/capture.rs` freezes every monitor with the `xcap` crate, crops selections from the frozen frames, and stitches rectangles that cross monitors (`compose`).
- `src-tauri/src/window_list.rs` lists the windows on screen (and their controls) when a capture starts, through the Win32 API (`windows` crate).
- `src-tauri/src/overlay.rs` runs a capture session. It creates one overlay window per monitor and reuses it, shows the overlays, saves the confirmed region, and then runs the after-capture action (copy and/or open the editor). The module comment describes the whole flow.
- `src-tauri/src/protocol.rs` serves frozen frames, thumbnails, and originals to the pages at `http://snapshot.localhost/...`.
- `src-tauri/src/editor.rs` opens one editor window per capture (`open_editor_window`, also used after a capture) and runs the tray's Quit (`quit_after_saving`: asks open editors to save, waits for their answer, then exits).
- `src-tauri/src/export.rs` copies the edited PNG to the clipboard and saves exports through the save dialog. `copy_image_to_clipboard` is the one clipboard helper for every Copy.
- `src-tauri/src/library.rs` stores captures, metadata, thumbnails, and edits, one folder per capture. Its unit tests live in the same file.
- `src-tauri/src/settings.rs` loads and saves `settings.json`, including the after-capture action (`AfterCapture`).
- `src/main.ts` is the main window: the library grid and the hotkey setting.
- `src/overlay.ts` is the capture overlay: window hover, selection, handles, loupe, and the F/A shortcuts. All positions are in the monitor's physical pixels.
- `src/editor.ts` sets up the editor window: it calls the `install…` functions of the modules below, in order, and opens the capture. The modules call each other's functions but run no setup code when imported.
  - Window code in `src/editor/`: `state.ts` (the shared state, one documented object, and derived getters such as `currentDocument`), `dom.ts` (page elements and status messages), `view.ts` (drawing the canvas, zoom and pan, pointer-to-image coordinates), `edits.ts` (commit, undo/redo, selection, autosave), `toolbar.ts` (tool choice, crop apply/cancel/reset, style and font size, toolbar wiring), `text-editing.ts` (typing into labels, placing labels), `copy-export.ts`, `pointer.ts` (gestures, cursor, wheel), `keyboard.ts` (shortcuts), and `lifecycle.ts` (loading, and saving on close or Quit).
  - Pure logic in `src/editor/`: `model.ts` (annotation types and the `edits.json` format), `geometry.ts` (hit testing, handles, move and resize, Shift constraints), `history.ts` (undo/redo), `viewport.ts` (zoom and pan), `autosave.ts`, `render.ts` (draws annotations in image pixels; takes the original as `source` for blur and pixelate), `export.ts` (flattens the original and annotations at native resolution for Copy and Export), `crop.ts` (crop geometry and `effectiveCrop`, the shown and exported rectangle), `redact.ts` (blur and pixelate on pixel buffers), `labels.ts` (text, callout, and step layout, text box frames, and step numbering), `paint.ts` (what an annotation's style paints: outline, fill and opacity, text colour, arrow heads; old styles included), `label-tools.ts` (what the Text, Callout, and Step tools do), and `text-field.ts` (the typing field over the canvas). Tests sit next to them as `*.test.ts`.
- Each kind of window has its own HTML page (`index.html`, `overlay.html`, `editor.html`), listed in `vite.config.ts`.
- `src-tauri/icons/app-icon.svg` is the icon source. Regenerate the icons with `npx tauri icon src-tauri/icons/app-icon.svg -o src-tauri/icons`, then delete the `android`, `ios`, and `icon.icns` output.
