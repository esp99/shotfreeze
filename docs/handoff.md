# Handoff

- Done: TASK-4 (region overlay; owner accepted, Enter only), TASK-26 (Esc steps back; owner tested), TASK-5 (window capture), TASK-8 (library), TASK-9 (editor foundation).
- Merged into main, waiting on the live check in the app: TASK-10 (crop), TASK-11 (shapes), TASK-12 (text, callouts, steps), TASK-13 (blur, pixelate, highlight), TASK-14 (copy and export), TASK-23 (image loaded in CORS mode so canvases stay readable). They were built in parallel by agents in worktrees and pass `npm test` (101), `npm run build`, `cargo test` (23), and `cargo build`; nothing in them has run in the app yet. Each task's notes hold its live checklist.
- TASK-6 (full-screen) has F and A verified; its AC #3 and TASK-19 need a monitor at 150%. The owner allowed changing one monitor's scaling for that.
- Verified on Windows 11 in `tauri dev`, on both monitors at 100% scaling: DISPLAY4 (primary, at 0,0) and DISPLAY1 (at -1920,0). Region, monitor, window, control, spanning-window, and maximised-window captures match a GDI grab pixel for pixel. The all-monitors capture stitches correctly; the only differences were live screen content.
- Scaled displays are untested for everything (TASK-19).
- Editor follow-ups in the backlog: TASK-24 (flush edits when quitting from the tray), TASK-25 (arrow-key nudging and multi-select).
- `src-tauri\target\release\snapshot-manager.exe` is only as current as the last `npm.cmd run tauri build`; use `tauri dev` to test current code.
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
