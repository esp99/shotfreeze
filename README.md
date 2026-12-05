# Snapshot Manager

A Windows desktop app for taking, organizing, and annotating screenshots. It works offline.

## Status

The app runs from the tray. A capture freezes every monitor and shows an overlay for selecting a region (TASK-4). The main window is a thumbnail library of past captures (TASK-8), and opening a capture shows it in a basic editor window. Window and full-screen capture (TASK-5, TASK-6) and the annotation tools (TASK-9 onward) are next.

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
- In the capture overlay, drag to select an area. Releasing the mouse saves it to the library. To adjust the selection before saving, hold **Shift** while releasing: you can then drag the handles or move the selection, and press **Enter** or **Tab**, or double-click, to save. **Esc** or a right-click cancels. The loupe next to the pointer shows the pixels under it, with their position and colour.
- In the library, click a thumbnail to open the capture. Each card also has **Copy** (image to the clipboard), **Show in folder**, and **Delete** (click twice to confirm).
- Windows 11 normally reserves Print Screen for Snipping Tool. If that setting is on, the app warns you at startup. To use Print Screen, turn off **Use the Print screen key to open screen capture** in Windows Settings, or pick another hotkey. The option is under **Bluetooth & devices > Keyboard** on current builds and under **Accessibility > Keyboard** on older Windows 11 versions. If another app already owns the chosen hotkey, the app also tells you.

## Where data lives

- Captures: `%LOCALAPPDATA%\local.snapshotmanager.desktop\library\<capture id>\`, with `original.png` (lossless and never modified), `metadata.json` (time, size, source), `thumbnail.png` (rebuilt from the original if missing), and `edits.json` (annotations, written by the editor later).
- To run against a different library folder, for example a test library under `.operator\`, set `SNAPSHOT_MANAGER_LIBRARY` to that folder before starting the app.
- Settings: `%APPDATA%\local.snapshotmanager.desktop\settings.json`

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
cd src-tauri; cargo test   # storage and crop tests
```

If `cargo` is not found right after installing rustup, open a new terminal so `%USERPROFILE%\.cargo\bin` is on PATH.

## Code map

- `src-tauri/src/main.rs` sets up the app: plugins, shared state, Tauri commands, and hide-on-close.
- `src-tauri/src/tray.rs` creates the tray icon and menu.
- `src-tauri/src/hotkey.rs` registers the global hotkey and reports conflicts, including the Snipping Tool setting.
- `src-tauri/src/capture.rs` freezes every monitor with the `xcap` crate and crops selections from the frozen frames.
- `src-tauri/src/overlay.rs` runs a capture session. It creates one overlay window per monitor and reuses it, shows the overlays, and saves the confirmed region. The module comment describes the whole flow.
- `src-tauri/src/protocol.rs` serves frozen frames, thumbnails, and originals to the pages at `http://snapshot.localhost/...`.
- `src-tauri/src/editor.rs` opens one editor window per capture.
- `src-tauri/src/library.rs` stores captures, metadata, thumbnails, and edits, one folder per capture. Its unit tests live in the same file.
- `src-tauri/src/settings.rs` loads and saves `settings.json`.
- `src/main.ts` is the main window: the library grid and the hotkey setting.
- `src/overlay.ts` is the capture overlay: selection, handles, and loupe. All positions are in the monitor's physical pixels.
- `src/editor.ts` is the editor window. For now it only shows the capture and loads its edits; TASK-9 builds the canvas.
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

- TASK-8 (library) is Done. TASK-4 (overlay) is In Progress: all its acceptance criteria are verified, and it waits for the owner to try the confirm behaviour (release captures; Shift-release, then Enter or Tab; Esc cancels) and accept it or ask for changes. The task notes in Backlog have the details and measurements.
- Verified on Windows 11 with the dev and release builds, on both monitors at 100% scaling: DISPLAY4 (primary, at 0,0) and DISPLAY1 (at -1920,0). The overlay appears about 0.3 s after the hotkey, and saved regions match the screen pixel for pixel. The library handled 400 generated captures smoothly.
- Follow-ups in the backlog, all low priority: scaled displays (TASK-19), a capture options panel with delayed capture (TASK-20), selections across two monitors (TASK-21), and thumbnails that show edits (TASK-22). Drawing saved annotations in the editor belongs to TASK-9.
- `scripts\capture-test.ps1` checks a region capture end to end. It presses Print Screen, drags with simulated input, and compares the saved PNG with a GDI grab, printing PASS or CHECK. Pass physical pixel coordinates, for example `-Left -1700 -Top 300 -Right -1101 -Bottom 700` for the left monitor. It needs the app running with Print Screen as the hotkey. Its captures go into the library in use, so delete them afterwards.
- Testing tips: a simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey, but `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts. The tray icon sits in the hidden-icons area, and UI Automation can find it by the name "Snapshot Manager". Starting the exe a second time brings the main window forward. Scripts that read window positions must set per-monitor DPI awareness to get physical pixels.
- In `tauri dev`, the first page loads after Vite starts are slow, by several seconds. The first capture then takes that long to show its overlay, and the main window can stay blank meanwhile. The release build doesn't do this.
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app.
