# Code map

- `src-tauri/src/main.rs` sets up the app: plugins, shared state, Tauri commands, and hide-on-close.
- `src-tauri/src/tray.rs` creates the tray icon and menu.
- `src-tauri/src/capture_options.rs` opens the capture options panel (`capture-options.html`, `src/capture-options.ts`; the types it offers are listed in `src/capture-types.ts`), runs the countdown of a delayed capture in a window that never takes focus (`capture-countdown.html`, `src/capture-countdown.ts`), and then starts the chosen type (`begin_capture`).
  The module comment describes the flow.
- `src-tauri/src/hotkey.rs` registers the global hotkey and reports conflicts, including the Snipping Tool setting.
- `src-tauri/src/capture.rs` freezes every monitor with the `xcap` crate and builds images of desktop rectangles from the frozen frames, stitching those that cross monitors and leaving uncovered parts transparent (`compose`).
- `src-tauri/src/window_list.rs` lists the windows on screen (and their controls) when a capture starts, through the Win32 API (`windows` crate).
- `src-tauri/src/overlay.rs` runs a capture session.
  It creates one overlay window per monitor and reuses it, shows the overlays, saves the confirmed region (which can cover several monitors), takes full-screen captures without the overlay for the options panel (`capture_full_screen`), and then runs the after-capture action (copy and/or open the editor).
  The module comment describes the whole flow.
- `src-tauri/src/scroll_capture.rs` runs a scrolling capture (started from the overlay with S, `overlay_scroll_capture`): opens the control bar (`scroll-control.html`, `src/scroll-control.ts`; its texts and buttons per status are in `src/scroll-status.ts`), sends wheel input, grabs the region after each step, feeds the stitcher, keeps Esc for itself while it runs (`EscapeKey`), falls back to manual scrolling when the window does not scroll, and saves the result like any capture.
  The module comment describes the flow.
- `src-tauri/src/scroll_stitch.rs` stitches the frames of a scrolling capture into one tall image (`ScrollStitcher`): finds how far the content moved between frames, keeps fixed headers and footers once, reports the end of the content, and says when a frame lies above the last one or fits nowhere.
  It refuses doubtful matches, because in a list of numbered files every row looks alike.
  Pure pixel logic with unit tests on made-up frames.
- `src-tauri/src/recording/` is the video recording engine, without any UI. `mod.rs` holds `Recording::start` and `stop` and the recording thread; `screen.rs` captures pictures of part of a monitor (Windows Graphics Capture), `sound.rs` listens to the computer's sound and the microphone, `encoder.rs` writes the MP4 (Media Foundation), `timing.rs` decides when frames are due and where sound belongs, and mixes the two sources (pure logic with tests), `trim.rs` exports a part of a recording as MP4, and `gif.rs` as an animated GIF (Windows Imaging Component), with the colours chosen by `palette.rs`.
  `src-tauri/examples/record_region.rs` runs it from the command line.
- `src-tauri/src/record_session.rs` runs one recording for the user: the bar (`record-control.html`, `src/record-control.ts`; its texts and buttons are in `src/record-status.ts`), the red outline (`record-outline.html`), countdown, Stop and Cancel, and saving.
  It starts from the overlay (`overlay_record`).
  The module comment describes the flow.
- `src-tauri/src/notice.rs` shows what failed in a small window (`notice.html`, `src/notice.ts`); `report_failure` in `overlay.rs` uses it.
  A crash in a capture becomes such a message too (`catch_crash`), and `CaptureLock`, also in `overlay.rs`, lets the next capture start.
- `src-tauri/src/viewer.rs` opens a viewer window per recording and exports recordings as MP4 or GIF; the page is `viewer.html` (`src/viewer.ts`, with the trim and timeline logic in `src/viewer/trim.ts`). `src/gif-export.ts` is the GIF dialog of the viewer and the library, and `src/gif-options.ts` its choices.
- `src-tauri/src/protocol.rs` serves frozen frames, thumbnails, originals, and recordings (in byte ranges) to the pages (a `?v=` on a thumbnail URL only defeats the WebView's cache) at `http://snapshot.localhost/...`.
  These URLs exist only inside the app's WebViews; they are not a network server.
- `src-tauri/src/editor.rs` opens one editor window per capture (`open_editor_window`, also used after a capture) and runs the tray's Quit (`quit_after_saving`: asks open editors to save, waits for their answer, then exits).
- `src-tauri/src/export.rs` copies the edited PNG to the clipboard and saves exports through the save dialog. `copy_image_to_clipboard` is the one clipboard helper for every Copy.
- `src-tauri/src/library.rs` stores captures and recordings, metadata, thumbnails, edits, and trims, one folder per capture.
  A recording is stored from its start (`begin_recording`), so a crash does not lose it.
  An edited thumbnail carries the modification time of the `edits.json` it shows; `stale_thumbnails` lists those that differ, `save_edited_thumbnail` saves one (commands `stale_thumbnails`, `save_thumbnail`, and the `edits-saved` event in `main.rs`).
  Its unit tests live in the same file.
- `src-tauri/src/settings.rs` loads and saves `settings.json`, including the after-capture action (`AfterCapture`) and the editor's per-tool and quick styles (`AnnotationStyle`, `QuickStyle`; commands in `editor.rs`).
- `src/main.ts` is the main window: the library grid, its cards and their right-click menu, and the settings.
- `src/thumbnails.ts` (`ThumbnailUpdater`) redraws the thumbnails of edited captures for the library, one at a time, after `edits-saved` or for `stale_thumbnails`; `src/thumbnail-worker.ts` does the drawing in a web worker with `drawEditedImage` from `src/editor/export.ts`.
- `src/context-menu.ts` is the small right-click menu the library uses instead of the WebView's own.
- `src/overlay.ts` is the capture overlay: window hover, selection, handles, loupe, and the F/A/S shortcuts.
  All positions are in physical desktop pixels, shared by every monitor's overlay: the overlay running a drag sends the selection to the others (`shareSelection`).
  The selection geometry is in `src/overlay/selection.ts` and the help line in `src/overlay/hint.ts` (both pure, with tests).
  The capture bar is in `src/overlay/bar.ts` (what is captured and how the bar and keys change it; pure, with tests) and `src/overlay/bar-view.ts` (its buttons on screen); its delay runs through `overlay_delay` and the countdown in `capture_options.rs`.
- `src/editor.ts` sets up the editor window: it calls the `install…` functions of the modules below, in order, and opens the capture. The modules call each other's functions but run no setup code when imported.
  - Window code in `src/editor/`: `state.ts` (the shared state, one documented object, and derived getters such as `currentDocument`), `dom.ts` (page elements and status messages), `view.ts` (drawing the canvas, zoom and pan, pointer-to-image coordinates), `edits.ts` (commit, undo/redo, selection, arrow-key nudging, autosave), `toolbar.ts` (tool rail, crop apply/cancel/reset, top and status bar wiring), `inspector.ts` (the style panel: the selected annotations' or the active tool's style, mixed values in a group, font size, Delete, hiding the panel), `text-editing.ts` (typing into labels, placing labels), `copy-export.ts`, `pointer.ts` (gestures including the marquee and Shift+click, cursor, wheel), `keyboard.ts` (shortcuts), `leave.ts` (closing with Esc, and the question before it), and `lifecycle.ts` (loading, and saving on close or Quit).
  - Pure logic in `src/editor/`: `model.ts` (annotation types and the `edits.json` format), `geometry.ts` (hit testing, handles, move and resize, Shift constraints), `selection.ts` (several selected annotations: marquee hit test, group move, delete, and restyle), `history.ts` (undo/redo), `viewport.ts` (zoom and pan), `autosave.ts`, `render.ts` (draws annotations in image pixels; takes the original as `source` for blur and pixelate), `export.ts` (flattens the original and annotations at native resolution for Copy and Export, or scaled down for thumbnails), `crop.ts` (crop geometry and `effectiveCrop`, the shown and exported rectangle), `redact.ts` (blur and pixelate on pixel buffers), `labels.ts` (text, callout, and step layout, text box frames, and step numbering), `paint.ts` (what an annotation's style paints: outline, fill and opacity, text colour, arrow heads; old styles included), `label-tools.ts` (what the Text, Callout, and Step tools do), `quick-styles.ts` (built-in and saved quick styles, applying one to a kind, preview samples), and `text-field.ts` (the typing field over the canvas).
    Tests sit next to them as `*.test.ts`.
- Each kind of window has its own HTML page (`index.html`, `overlay.html`, `editor.html`, `scroll-control.html`, `capture-options.html`, `capture-countdown.html`, `notice.html`, `record-control.html`, `record-outline.html`, `viewer.html`), listed in `vite.config.ts`.
- `src-tauri/icons/app-icon.svg` is the icon source. Regenerate the icons with `npx tauri icon src-tauri/icons/app-icon.svg -o src-tauri/icons`, then delete the `android`, `ios`, and `icon.icns` output.
