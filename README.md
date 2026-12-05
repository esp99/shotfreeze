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

## More documentation

- [User guide](docs/user-guide.md): using the app and where data lives
- [Code map](docs/code-map.md): what each source file does
- [Handoff](docs/handoff.md): current state, verification status, and testing tips
- [Product scope and stack](docs/product.md)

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

## Backlog

Install the CLI once with `npm i -g backlog.md`, then run these from the repository root:

```powershell
backlog board            # Kanban board in the terminal
backlog browser          # web UI at http://localhost:6420
backlog task list --plain
```
