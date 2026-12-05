# Snapshot Manager

A Windows desktop app for taking, organizing, and annotating screenshots. It works offline.

## Status

The app runs from the tray. A capture freezes every monitor and shows an overlay for selecting a region (TASK-4), a window or control (TASK-5), one monitor, or all monitors (TASK-6). The main window is a thumbnail library of past captures (TASK-8). Opening a capture shows it in the editor (TASK-9) with zoom, pan, and undo/redo. The editor has shapes (TASK-11), text, callouts, and numbered steps (TASK-12), highlight, blur, and pixelate (TASK-13), crop (TASK-10), and copy and PNG export (TASK-14). All edits are editable objects stored next to the untouched original.

The roadmap lives in Backlog.md, grouped into milestones:

1. App shell: Tauri scaffold, tray, global hotkey, capture storage
2. Region and window capture: frozen-screen overlay with region, window, and full-screen selection
3. Library and editor: capture history, annotation tools, non-destructive edits, clipboard and PNG export
4. Scrolling capture
5. Browser full-page capture (Chrome extension)
6. Video recording (later)

## Using the app

- The app starts in the tray (in the hidden-icons area by default). Left-click the icon to open the main window. Right-click it for **New capture**, **Open library**, and **Quit**. Closing the main window keeps the app running in the tray.
- The default capture hotkey is **Print Screen**. You can change it under **Settings** in the main window, for example to `Ctrl+Shift+S`.
- In the capture overlay:
  - Hovering highlights the window under the pointer; a click saves it. Hold **Ctrl** to highlight the control under the pointer instead (classic apps only; browsers and modern apps draw their controls themselves). **Shift**-click turns the window into an adjustable selection.
  - Drag to select an area. Releasing the mouse saves it to the library. To adjust the selection before saving, hold **Shift** while releasing: you can then drag the handles or move the selection, and press **Enter** or double-click to save.
  - **F** saves the whole monitor under the pointer. **A** saves all monitors as one image.
  - **Esc** or a right-click steps back: it drops a selection you are dragging or adjusting, so you can choose again on the same frozen screen. With nothing selected, it closes the overlay without saving. The loupe next to the pointer shows the pixels under it, with their position and colour.
- In the editor:
  - Shapes: pick **Rectangle** (R), **Ellipse** (E), **Arrow** (A), or **Line** (L) and drag. Hold **Shift** for squares and circles, or lines and arrows in 45° steps; Shift works the same way while dragging a handle. **Fill** fills rectangles and ellipses with the colour.
  - **Text** (T): click to type; click an existing text to edit it. Enter starts a new line; Esc, Ctrl+Enter, or clicking elsewhere finishes. Empty text removes the label. **Callout** (K): drag from what to point at to where the bubble goes, then type; with Select, drag the tail's handle to re-aim it. **Step** (N): click to add the next numbered circle; steps renumber when one is deleted. With Select, double-click a text or callout to edit it. **Size** sets the font size in image pixels. Shortcuts are off while typing.
  - **Highlight** (H) marks an area with a see-through colour. **Blur** (B) and **Pixelate** (P) hide an area. They are computed from the original's pixels, so they stay editable, and no original pixels survive under them in a copy or export. They always sit directly on the image, below other annotations. Their strength is fixed.
  - **Crop** (C) frames the crop area over the whole image: drag its handles, drag inside to move it, or drag outside to draw a new one. **Enter**, a double-click, or picking another tool applies it; **Esc** discards the change; **Reset crop** removes it. Cropping never changes the original or moves annotations.
  - With **Select** (V), click a shape's outline (or anywhere on filled shapes, labels, highlights, and blurs) to select it, then drag it, drag its handles, restyle it, or press **Delete**. **Ctrl+Z** and **Ctrl+Y** undo and redo every edit, including crops.
  - **Copy** (Ctrl+C) puts the edited image on the clipboard and **Export…** (Ctrl+S) saves it as a PNG. Both use the original's full resolution and the crop, and match the editor at 100% zoom. Neither changes the stored capture. Exports can't be saved inside the library folder.
  - Scroll or drag empty canvas to pan; **Ctrl**+scroll, **Ctrl+0** (fit), and **Ctrl+1** (100%) zoom.
  - Edits save automatically and stay editable; the original image is never changed. The last colour, width, and fill are remembered in `settings.json`, the font size in the editor's local storage.
- In the library, click a thumbnail to open the capture. Each card also has **Copy** (image to the clipboard), **Show in folder**, and **Delete** (click twice to confirm).
- Windows 11 normally reserves Print Screen for Snipping Tool. If that setting is on, the app warns you at startup. To use Print Screen, turn off **Use the Print screen key to open screen capture** in Windows Settings, or pick another hotkey. The option is under **Bluetooth & devices > Keyboard** on current builds and under **Accessibility > Keyboard** on older Windows 11 versions. If another app already owns the chosen hotkey, the app also tells you.

## Where data lives

- Captures: `%LOCALAPPDATA%\local.snapshotmanager.desktop\library\<capture id>\`, with `original.png` (lossless and never modified), `metadata.json` (time, size, source), `thumbnail.png` (rebuilt from the original if missing), and `edits.json` (annotations and an optional `crop` rectangle: `version` 1, coordinates in the original's pixels; written by the editor).
- To run against a different library folder, for example a test library under `.operator\`, set `SNAPSHOT_MANAGER_LIBRARY` to that folder before starting the app.
- Settings: `%APPDATA%\local.snapshotmanager.desktop\settings.json` (capture hotkey and the editor's last colour and width). `SNAPSHOT_MANAGER_LIBRARY` does not move it.

## Building on Windows

Prerequisites:

- Rust MSVC toolchain through rustup (`winget install Rustlang.Rustup`)
- Visual Studio 2022 Build Tools with the **Desktop development with C++** workload, which includes the MSVC linker and the Windows SDK
- WebView2 runtime (included with Windows 11)
- Node.js 24

Run these from the repository root:

```powershell
npm.cmd ci
npm.cmd run tauri dev      # run the app with hot reload
npm.cmd run tauri build    # installer at src-tauri\target\release\bundle\nsis\
npm.cmd test               # editor logic tests (Node runs the TypeScript directly)
cd src-tauri; cargo test   # storage, crop, and stitching tests
```

If `cargo` is not found right after installing rustup, open a new terminal so `%USERPROFILE%\.cargo\bin` is on PATH.

## Code map

- `src-tauri/src/main.rs` sets up the app: plugins, shared state, Tauri commands, and hide-on-close.
- `src-tauri/src/tray.rs` creates the tray icon and menu.
- `src-tauri/src/hotkey.rs` registers the global hotkey and reports conflicts, including the Snipping Tool setting.
- `src-tauri/src/capture.rs` freezes every monitor with the `xcap` crate, crops selections from the frozen frames, and stitches rectangles that cross monitors (`compose`).
- `src-tauri/src/window_list.rs` lists the windows on screen (and their controls) when a capture starts, through the Win32 API (`windows` crate).
- `src-tauri/src/overlay.rs` runs a capture session. It creates one overlay window per monitor and reuses it, shows the overlays, and saves the confirmed region. The module comment describes the whole flow.
- `src-tauri/src/protocol.rs` serves frozen frames, thumbnails, and originals to the pages at `http://snapshot.localhost/...`.
- `src-tauri/src/editor.rs` opens one editor window per capture.
- `src-tauri/src/export.rs` copies the edited PNG to the clipboard and saves exports through the save dialog.
- `src-tauri/src/library.rs` stores captures, metadata, thumbnails, and edits, one folder per capture. Its unit tests live in the same file.
- `src-tauri/src/settings.rs` loads and saves `settings.json`.
- `src/main.ts` is the main window: the library grid and the hotkey setting.
- `src/overlay.ts` is the capture overlay: window hover, selection, handles, loupe, and the F/A shortcuts. All positions are in the monitor's physical pixels.
- `src/editor.ts` is the editor window: canvas, tools, input, autosave, and closing. Its pure logic lives in `src/editor/`: `model.ts` (annotation types and the `edits.json` format), `geometry.ts` (hit testing, handles, move and resize), `history.ts` (undo/redo), `viewport.ts` (zoom and pan), `autosave.ts`, `render.ts` (draws annotations in image pixels; takes the original as `source` for blur and pixelate), `export.ts` (flattens the original and annotations at native resolution for Copy and Export), `crop.ts` (crop geometry and `effectiveCrop`, the shown and exported rectangle), `redact.ts` (blur and pixelate on pixel buffers), `labels.ts` (text, callout, and step layout and step numbering), `label-tools.ts` (what the Text, Callout, and Step tools do), and `text-field.ts` (the typing field over the canvas). Shift constraints live in `geometry.ts`. Tests sit next to them as `*.test.ts`.
- Each kind of window has its own HTML page (`index.html`, `overlay.html`, `editor.html`), listed in `vite.config.ts`.
- `src-tauri/icons/app-icon.svg` is the icon source. Regenerate the icons with `npx tauri icon src-tauri/icons/app-icon.svg -o src-tauri/icons`, then delete the `android`, `ios`, and `icon.icns` output.

## Backlog

Install the CLI once with `npm i -g backlog.md`, then run these from the repository root:

```powershell
backlog board            # Kanban board in the terminal
backlog browser          # web UI at http://localhost:6420
backlog task list --plain
```

## Handoff

- Done: TASK-4 (region overlay; owner accepted, Enter only), TASK-5 (window capture), TASK-8 (library), TASK-9 (editor foundation).
- Merged into main, waiting on the live check in the app: TASK-10 (crop), TASK-11 (shapes), TASK-12 (text, callouts, steps), TASK-13 (blur, pixelate, highlight), TASK-14 (copy and export), TASK-23 (image loaded in CORS mode so canvases stay readable), TASK-26 (Esc steps back; the owner will try it). They were built in parallel by agents in worktrees and pass `npm test` (101), `npm run build`, `cargo test` (23), and `cargo build`; nothing in them has run in the app yet. Each task's notes hold its live checklist.
- TASK-6 (full-screen) has F and A verified; its AC #3 and TASK-19 need a monitor at 150%. The owner allowed changing one monitor's scaling for that.
- Verified on Windows 11 in `tauri dev`, on both monitors at 100% scaling: DISPLAY4 (primary, at 0,0) and DISPLAY1 (at -1920,0). Region, monitor, window, control, spanning-window, and maximised-window captures match a GDI grab pixel for pixel. The all-monitors capture stitches correctly; the only differences were live screen content.
- Scaled displays are untested for everything (TASK-19).
- Editor follow-ups in the backlog: TASK-24 (flush edits when quitting from the tray), TASK-25 (arrow-key nudging and multi-select).
- `src-tauri	argetelease\snapshot-manager.exe` is only as current as the last `npm.cmd run tauri build`; use `tauri dev` to test current code.
- `scripts\capture-test.ps1` checks one capture end to end and prints PASS or CHECK. It presses Print Screen, makes the selection with simulated input, and compares the saved PNG with a GDI grab. On CHECK it says where the differences are and saves the reference image to `.operator\`.
  - Modes: `-Mode Region` (default; drag between physical pixel corners, for example `-Left -1700 -Top 300 -Right -1101 -Bottom 700`), `-Mode Monitor -Left x -Top y` (F), `-Mode All` (A), and `-Mode Window -Left x -Top y [-Control]` (click the window, or with Ctrl the control, at that point).
  - It needs the app running with Print Screen as the hotkey. Its captures go into the library in use, so point `SNAPSHOT_MANAGER_LIBRARY` at a test folder or delete them afterwards.
  - Live screen content, such as a terminal's spinner or the clock, shows up as small differences.
- Testing tips:
  - A simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey. `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts.
  - The tray icon sits in the hidden-icons area; UI Automation finds it by the name "Snapshot Manager". Starting the exe a second time brings the main window forward.
  - Scripts that read window positions must set per-monitor DPI awareness to get physical pixels.
  - To drive the web pages without moving the mouse, start the app with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` and use the DevTools protocol (the TASK-9 checks did this). `window.__TAURI_INTERNALS__.invoke('open_capture', { id })` from the main page opens an editor. Close windows with `WM_CLOSE`, as the title bar does; the page itself may not close its window.
- In `tauri dev`, the first page loads after Vite starts are slow, by several seconds. The first capture then takes that long to show its overlay, and the main window can stay blank meanwhile. The release build doesn't do this.
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app.
