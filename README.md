# Snapshot Manager

A Windows desktop app for taking, organizing, and annotating screenshots. It works offline.

## Status

The app shell is in place: it runs from the tray, takes a capture from a global hotkey or the tray menu, and stores captures locally. For now, a capture grabs the whole monitor under the mouse pointer. The frozen-screen overlay for picking a region, window, or monitor is next (TASK-4).

The roadmap lives in Backlog.md, grouped into milestones:

1. App shell: Tauri scaffold, tray, global hotkey, capture storage
2. Region and window capture: frozen-screen overlay with region, window, and full-screen selection
3. Library and editor: capture history, annotation tools, non-destructive edits, clipboard and PNG export
4. Scrolling capture
5. Browser full-page capture (Chrome extension)
6. Video recording (later)

## Using the app

- The app starts in the tray (in the hidden-icons area by default). Left-click the icon to open the main window. Right-click it for **New capture**, **Open library**, and **Quit**. Closing the main window keeps the app running in the tray.
- The default capture hotkey is **Print Screen**. You can change it in the main window, for example to `Ctrl+Shift+S`.
- Windows 11 normally reserves Print Screen for Snipping Tool. If that setting is on, the app warns you at startup. To use Print Screen, turn off **Use the Print screen key to open screen capture** in Windows Settings, or pick another hotkey. The option is under **Bluetooth & devices > Keyboard** on current builds and under **Accessibility > Keyboard** on older Windows 11 versions. If another app already owns the chosen hotkey, the app also tells you.

## Where data lives

- Captures: `%LOCALAPPDATA%\local.snapshotmanager.desktop\library\<capture id>\`, with `original.png` (lossless and never modified), `metadata.json` (time, size, source), and `edits.json` (annotations, written by the editor later).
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
cd src-tauri; cargo test   # storage tests
```

If `cargo` is not found right after installing rustup, open a new terminal so `%USERPROFILE%\.cargo\bin` is on PATH.

## Code map

- `src-tauri/src/main.rs` sets up the app: plugins, shared state, Tauri commands, and hide-on-close.
- `src-tauri/src/tray.rs` creates the tray icon and menu.
- `src-tauri/src/hotkey.rs` registers the global hotkey and reports conflicts, including the Snipping Tool setting.
- `src-tauri/src/capture.rs` captures the monitor under the cursor with the `xcap` crate. TASK-4 replaces this with the overlay.
- `src-tauri/src/library.rs` stores captures, metadata, and edits, one folder per capture. Its unit tests live in the same file.
- `src-tauri/src/settings.rs` loads and saves `settings.json`.
- `src/main.ts` is the main window: hotkey setting and a plain capture list. The full library view comes in TASK-8.
- `src-tauri/icons/app-icon.svg` is the icon source. Regenerate the icons with `npx tauri icon src-tauri/icons/app-icon.svg -o src-tauri/icons`, then delete the `android`, `ios`, and `icon.icns` output.

## Backlog

Install the CLI once with `npm i -g backlog.md`, then run these from the repository root:

```powershell
backlog board            # Kanban board in the terminal
backlog browser          # web UI at http://localhost:6420
backlog task list --plain
```

## Handoff

- Verified on Windows 11 through the dev build: the app starts to the tray and stays running after its window is closed. A test hotkey (Ctrl+Alt+Shift+S) and the tray's New capture both saved a lossless PNG with metadata. Open library, Quit, and the Delete button worked. The Print Screen conflict warning appeared. The release build and NSIS installer were also built and started.
- Not yet verified: capture on the second monitor (DISPLAY1, left of the primary) or on a scaled display. Only the primary DISPLAY4 was captured.
- Starting points for TASK-4: `start_capture` in `main.rs` is the single entry point for the hotkey, the tray, and the window button. Replace `capture::capture_monitor_under_cursor` there with the overlay flow and keep saving through `CaptureLibrary::save_capture`. The `CaptureSource` enum in `library.rs` only has `Monitor` and `Window` so far. Monitor names come from Windows as raw device names such as `\\.\DISPLAY4`.
- Testing tips: a simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey, but `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts. The tray icon sits in the hidden-icons area, and UI Automation can find it by the name "Snapshot Manager".
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app. That check belongs to TASK-4 and TASK-6, which own capture geometry.
