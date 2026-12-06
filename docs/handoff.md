# Handoff

- Done: TASK-4 to TASK-14, TASK-19, TASK-23, TASK-24, TASK-26, TASK-29. Milestone m-1 (capture) and the editor tools in m-2 are verified live.
- Verified on Windows 11 in `tauri dev` with DISPLAY1 (left, at -1920,0) at 150% and DISPLAY4 (primary, at 0,0) at 100%: region, monitor, window and control captures on the scaled monitor match a GDI grab pixel for pixel; the all-monitors capture stitches correctly. The owner checked the overlay on the scaled monitor by eye (sharp; size label, handles and loupe line up).
- Editor checks ran through the DevTools protocol (`.operator\live-editor-*.mjs`, not committed): every tool drawn and edited, crop, close and reopen, Copy and Export. At 100% the editor, the clipboard image and the exported PNG are identical, also on the 150% monitor after fixing the canvas sizing there (the buffer had one row too many, so the browser blurred it slightly).
- Session 2026-12-06 (unattended):
  - TASK-7: after-capture action in Settings (copy by default; open in the editor; both; save only). All four checked live on the 100% monitor.
  - TASK-29: `src/editor.ts` split into modules under `src/editor/` (see code map). Scripted runs on the old and new code gave identical edits.json and byte-identical copies.
  - TASK-24: Quit from the tray saves open editors first (at most 4 s).
  - TASK-28 (In Progress): three prototypes in `prototypes/editor-look/` (open `index.html` in a browser). The comparison is in the task. Waiting for the owner to pick a direction.
  - TASK-15 (In Progress): prototype `src-tauri/examples/scroll_stitch.rs` and decision-1. Notepad and Edge stitched correctly. Four follow-up tasks are proposed in the task notes; they are created once the owner approves.
- Owner checks for the next session:
  1. Copy as the default after-capture action: a capture now overwrites the clipboard. Change the default in `settings.rs` if you prefer otherwise.
  2. Run one capture with each Settings > After a capture option on the 150% monitor (only the 100% monitor was tested).
  3. Use the editor once, normally, after the split (TASK-29), including Export… and typing text.
  4. TASK-28: pick A, B, or C (my recommendation: A, the inspector panel).
  5. TASK-15: approve the four proposed follow-up tasks or change them. TASK-16 stays blocked until then.
- Side effects of the session: the earlier `tauri dev` session was ended by the TASK-24 Quit test and is not running now. Test runs changed the editor's remembered style (fill on) and font size (localStorage), which may now be small. Test captures are only in `.operator\test-library`. Notepad's window was moved and resized during the TASK-15 test (its test tab was closed again).
- Pre-existing: at 100% the copied or exported image differs from the on-screen editor in about 5 pixels, by one colour level, along an arrow's antialiased edge (same in the old code).
- Other helpers in `.operator\` (not committed): `set-after-capture.ps1` (changes the Settings option through UI Automation), `tray-quit.ps1` (Quit from the tray menu), `open-capture.mjs`, `type-unfinished.mjs`, `live-undo-zoom.mjs`, `proto-shots.mjs` (prototype screenshots in headless Edge), `scroll\` (TASK-15 test content).
- Next for the editor after TASK-28: TASK-27 (image jumps when the Crop tool opens at narrow widths), TASK-25 (arrow-key nudging, multi-select).
- `src-tauri\target\release\snapshot-manager.exe` is only as current as the last `npm.cmd run tauri build`; use `tauri dev` to test current code.
- `scripts\capture-test.ps1` checks one capture end to end and prints PASS or CHECK. It presses Print Screen, makes the selection with simulated input, and compares the saved PNG with a GDI grab. On CHECK it says where the differences are and saves the reference image to `.operator\`.
  - Modes: `-Mode Region` (default; drag between physical pixel corners, for example `-Left -1700 -Top 300 -Right -1101 -Bottom 700`), `-Mode Monitor -Left x -Top y` (F), `-Mode All` (A), and `-Mode Window -Left x -Top y [-Control]` (click the window, or with Ctrl the control, at that point).
  - It needs the app running with Print Screen as the hotkey. Its captures go into the library in use, so point `SNAPSHOT_MANAGER_LIBRARY` at a test folder or delete them afterwards.
  - Live screen content, such as a terminal's spinner or the clock, shows up as small differences.
  - GDI+ `CopyFromScreen` (the reference) reads the colour RGB(13,11,12) as transparent black; the script counts that case as matching.
- Testing tips:
  - A simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey. `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts.
  - The tray icon sits in the hidden-icons area; UI Automation finds it by the name "Snapshot Manager". Starting the exe a second time brings the main window forward.
  - Scripts that read window positions must set per-monitor DPI awareness to get physical pixels.
  - The export Save dialog is a child of the editor window in UI Automation, and its File name box was not found by name or id. WScript `SendKeys` (Alt+N, type the path, Enter) reaches it but dropped characters from a long path; use a short path or ask the owner to save.
  - To drive the web pages without moving the mouse, start the app with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` and use the DevTools protocol (the TASK-9 checks did this). `window.__TAURI_INTERNALS__.invoke('open_capture', { id })` from the main page opens an editor. Close windows with `WM_CLOSE`, as the title bar does; the page itself may not close its window.
- In `tauri dev`, the first page loads after Vite starts are slow, by several seconds. The first capture then takes that long to show its overlay, and the main window can stay blank meanwhile. The release build doesn't do this.
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app.
